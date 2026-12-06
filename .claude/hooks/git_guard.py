#!/usr/bin/env python3
"""UCHI+ git guard (PreToolUse hook on Bash). Owned by this project, not by claude-harness.

Complements .claude/hooks/guard_bash.py (claude-harness), which already handles force pushes,
--no-verify, history rewrites and `git add <secret file>`. This guard adds the checks that need
the repository's state:

  git commit
    deny  the commit would include a secret file (.env*, service-account / *-key.json,
          *.tfvars, *.tfstate, private keys) or text that looks like a private key or token
    ask   the commit would include a Google API key (configuration comes from env at runtime)
    ask   committing directly on main/master (main is deployed to production)
  git push / gh pr merge
    ask   the push or merge updates main (deploy.yml deploys main to Cloud Run and Firestore)
          or master (a stale branch that main replaced)

"Would be committed" means the index, plus every modified or untracked non-ignored file when
the same command also runs `git add`, or the commit uses -a/--all or a pathspec.

Accident prevention, not a security boundary: aliases, scripts and commands built from
variables are not seen. Opt out per person with UCHI_GIT_GUARD=off in
.claude/settings.local.json "env". An unexpected internal error blocks the command (exit 2).
"""
from __future__ import annotations

import json
import os
import re
import shlex
import subprocess
import sys

DENY = "deny"
ASK = "ask"

SEPARATOR_CHARS = set(";&|()\n")
SHELLS = {"sh", "bash", "zsh", "dash", "ksh"}
PREFIX_WORDS = {"command", "builtin", "exec", "env", "time", "nohup", "noglob"}
ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")

SECRET_PATH = re.compile(
    r"(^|/)("
    r"\.env(\.[^/]+)?|\.envrc"
    r"|[^/]*service-?account[^/]*\.json|[^/]*-key\.json|gcp-credentials\.json"
    r"|[^/]*\.tfvars(\.json)?|[^/]*\.tfstate(\.[^/]+)?"
    r"|[^/]*\.(pem|key|p12|pfx|jks|keystore)|id_(rsa|dsa|ecdsa|ed25519)"
    r")$",
    re.IGNORECASE,
)
SECRET_PATH_OK = re.compile(r"\.(example|sample|template)$", re.IGNORECASE)

# Patterns are written so that this file does not match itself.
SECRET_TEXT = (
    (re.compile(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----"), "秘密鍵 (PEM)"),
    # Real key files only (docs/gcp-learning.md quotes a truncated example that must not match).
    (re.compile(r'"private_key_id"\s*:\s*"[0-9a-f]{40}"'), "サービスアカウント鍵 (JSON)"),
    (re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}"), "GitHub トークン"),
    (re.compile(r"\bgithub_pat_[A-Za-z0-9_]{40,}"), "GitHub トークン"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "AWS アクセスキー"),
    (re.compile(r"\bxox[abposr]-[A-Za-z0-9-]{10,}"), "Slack トークン"),
    (re.compile(r"\bGOCSPX-[A-Za-z0-9_-]{20,}"), "Google OAuth クライアントシークレット"),
    (re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}"), "Anthropic API キー"),
    (re.compile(r"\b[sr]k_live_[A-Za-z0-9]{20,}"), "Stripe シークレットキー"),
)
API_KEY_TEXT = re.compile(r"\bAIza[0-9A-Za-z_-]{35}")

# git commit options that take a separate value (`-m msg`, `--author who`).
COMMIT_VALUE_SHORT = set("mFCct")
COMMIT_VALUE_LONG = {"--message", "--file", "--author", "--date", "--reuse-message", "--reedit-message",
                     "--fixup", "--squash", "--template", "--cleanup", "--trailer", "--pathspec-from-file"}
PUSH_VALUE_OPTS = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}
GIT_VALUE_OPTS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"}

MAX_FILE_BYTES = 1_000_000
MAX_SCAN_BYTES = 20_000_000
GIT_TIMEOUT = 15

DEPLOY_REASON = ("main は deploy.yml によって Cloud Run (本番) と Firestore のルール/インデックスへ自動デプロイされます。"
                 "通常は作業ブランチから PR を作り、CI が通ってからマージしてください")
MASTER_REASON = "master は main に置き換わった古いブランチで、CI もデプロイも対象外です。基点は main を使ってください"


# ---------------------------------------------------------------- command parsing
def tokenize(command: str) -> list[str] | None:
    lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|()\n")
    lexer.whitespace = " \t\r"
    lexer.whitespace_split = True
    try:
        return list(lexer)
    except ValueError:                       # unbalanced quotes: the harness guard asks about these
        return None


def is_separator(token: str) -> bool:
    return bool(token) and all(ch in SEPARATOR_CHARS for ch in token)


def segments(tokens: list[str]) -> list[list[str]]:
    out: list[list[str]] = [[]]
    for tok in tokens:
        if is_separator(tok):
            out.append([])
        else:
            out[-1].append(tok)
    return [seg for seg in out if seg]


def strip_prefixes(argv: list[str]) -> list[str]:
    i = 0
    while i < len(argv) and (ASSIGNMENT.match(argv[i]) or argv[i] in PREFIX_WORDS
                             or (argv[i].startswith("-") and i > 0 and argv[i - 1] == "env")):
        i += 1
    return argv[i:]


def resolve_dir(base: str, target: str) -> str:
    return os.path.normpath(os.path.join(base, os.path.expanduser(target)))


def git_split(args: list[str], cwd: str) -> tuple[str, str, list[str]]:
    """Return (working directory, subcommand, remaining args) of a `git ...` argv tail."""
    i = 0
    while i < len(args):
        arg = args[i]
        if arg in GIT_VALUE_OPTS:
            if arg == "-C" and i + 1 < len(args):
                cwd = resolve_dir(cwd, args[i + 1])
            i += 2
            continue
        if arg.startswith("-"):
            i += 1
            continue
        return cwd, arg, args[i + 1:]
    return cwd, "", []


def events(command: str, cwd: str, depth: int = 0) -> list[tuple[str, str, list[str]]]:
    """(kind, cwd, args) for each `git add|commit|push` and `gh pr merge` in the command."""
    tokens = tokenize(command)
    if tokens is None or depth > 3:
        return []
    found: list[tuple[str, str, list[str]]] = []
    for seg in segments(tokens):
        argv = strip_prefixes(seg)
        if not argv:
            continue
        prog = os.path.basename(argv[0])
        if prog == "cd":
            target = next((a for a in argv[1:] if not a.startswith("-")), "~")
            cwd = resolve_dir(cwd, target)
        elif prog in SHELLS:
            for i, arg in enumerate(argv[1:], start=1):
                if arg.startswith("-") and not arg.startswith("--") and "c" in arg and i + 1 < len(argv):
                    found += events(argv[i + 1], cwd, depth + 1)
                    break
        elif prog == "git":
            git_cwd, sub, rest = git_split(argv[1:], cwd)
            if sub in ("add", "commit", "push"):
                found.append((sub, git_cwd, rest))
        elif prog == "gh" and argv[1:3] == ["pr", "merge"]:
            found.append(("merge", cwd, argv[3:]))
    return found


def commit_widens_scope(args: list[str]) -> bool:
    """True if the commit takes files from the working tree (-a/--all, --include, --only, pathspec)."""
    i = 0
    while i < len(args):
        arg = args[i]
        if arg == "--":
            return i + 1 < len(args)
        if arg.startswith("--"):
            name = arg.split("=", 1)[0]
            if name in ("--all", "--include", "--only"):
                return True
            if name in COMMIT_VALUE_LONG and "=" not in arg:
                i += 1
        elif arg.startswith("-") and len(arg) > 1:
            for pos, ch in enumerate(arg[1:], start=1):
                if ch in "aio":
                    return True
                if ch in COMMIT_VALUE_SHORT:
                    if pos == len(arg) - 1:           # value is the next argument
                        i += 1
                    break
        else:
            return True                                # a pathspec
        i += 1
    return False


def push_targets(args: list[str], branch: str | None) -> list[str]:
    positional: list[str] = []
    every_branch = False
    i = 0
    while i < len(args):
        arg = args[i]
        if arg in PUSH_VALUE_OPTS:
            i += 2
            continue
        if arg in ("--all", "--mirror", "--branches"):
            every_branch = True
        elif not arg.startswith("-"):
            positional.append(arg)
        i += 1
    if every_branch:
        return ["main", "master"]
    targets = []
    for spec in positional[1:]:
        if spec.startswith(":") or spec in ("--tags",):
            continue                                   # deletions are the harness guard's job
        dst = spec.lstrip("+").split(":")[-1]
        dst = re.sub(r"^refs/heads/", "", dst)
        targets.append((branch or "") if dst == "HEAD" else dst)
    if not positional[1:] and branch:
        targets.append(branch)
    return targets


# ---------------------------------------------------------------- repository state
def git(args: list[str], cwd: str) -> bytes | None:
    try:
        proc = subprocess.run(["git", *args], cwd=cwd, capture_output=True, timeout=GIT_TIMEOUT)
    except (OSError, subprocess.SubprocessError):
        return None
    return proc.stdout if proc.returncode == 0 else None


def repo_root(cwd: str) -> str | None:
    if not os.path.isdir(cwd):
        return None
    out = git(["rev-parse", "--show-toplevel"], cwd)
    return out.decode("utf-8", "replace").strip() if out else None


def current_branch(root: str) -> str | None:
    out = git(["symbolic-ref", "--quiet", "--short", "HEAD"], root)
    return out.decode("utf-8", "replace").strip() if out else None


def z_list(out: bytes | None) -> list[str]:
    return [p for p in (out or b"").decode("utf-8", "replace").split("\0") if p]


def added_lines(diff: bytes | None) -> str:
    lines = (diff or b"").decode("utf-8", "replace").splitlines()
    return "\n".join(line[1:] for line in lines if line.startswith("+") and not line.startswith("+++"))


def read_text(path: str) -> str:
    try:
        if os.path.getsize(path) > MAX_FILE_BYTES:
            return ""
        with open(path, "rb") as fh:
            data = fh.read()
    except OSError:
        return ""
    return "" if b"\0" in data else data.decode("utf-8", "replace")


def scan_text(text: str, where: str, findings: list[tuple[str, str]]) -> None:
    for pattern, label in SECRET_TEXT:
        if pattern.search(text):
            findings.append((DENY, f"{where} に{label}らしき文字列があります"))
    if API_KEY_TEXT.search(text):
        findings.append((ASK, f"{where} に Google/Firebase の API キーらしき文字列があります"
                              "（このアプリは設定値を実行時の環境変数から読みます。src/lib/env.ts）"))


def check_commit(root: str, args: list[str], explicit_adds: list[str], widened: bool) -> list[tuple[str, str]]:
    findings: list[tuple[str, str]] = []
    branch = current_branch(root)
    if branch in ("main", "master"):
        findings.append((ASK, f"{branch} ブランチに直接コミットしようとしています。"
                              + (DEPLOY_REASON if branch == "main" else MASTER_REASON)))

    staged = z_list(git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMRT"], root))
    extra = z_list(git(["ls-files", "-z", "--modified", "--others", "--exclude-standard"], root)) if widened else []
    names = sorted(set(staged) | set(extra) | set(explicit_adds))
    bad = [n for n in names if SECRET_PATH.search(n) and not SECRET_PATH_OK.search(n)]
    if bad:
        shown = ", ".join(bad[:5]) + (" ..." if len(bad) > 5 else "")
        findings.append((DENY, f"秘密情報を含むファイルがコミットに入ろうとしています: {shown}。"
                               ".gitignore の対象にし、`git restore --staged <file>` で外してください"))

    budget = MAX_SCAN_BYTES
    staged_text = added_lines(git(["diff", "--cached", "-U0", "--no-color", "--no-ext-diff",
                                   "--diff-filter=ACMRT"], root))[:budget]
    budget -= len(staged_text)
    scan_text(staged_text, "ステージ済みの変更", findings)
    if widened and budget > 0:
        tracked_text = added_lines(git(["diff", "-U0", "--no-color", "--no-ext-diff"], root))[:budget]
        budget -= len(tracked_text)
        scan_text(tracked_text, "未ステージの変更", findings)
        untracked = z_list(git(["ls-files", "-z", "--others", "--exclude-standard"], root))
        for rel in untracked:
            if budget <= 0:
                break
            text = read_text(os.path.join(root, rel))
            budget -= len(text)
            scan_text(text, rel, findings)
    return findings


def analyze(command: str, cwd: str) -> list[tuple[str, str]]:
    found = events(command, cwd)
    if not found:
        return []
    findings: list[tuple[str, str]] = []
    adds_by_root: dict[str, list[str]] = {}
    for kind, ev_cwd, args in found:
        if kind == "add":
            root = repo_root(ev_cwd)
            if root:
                paths = [os.path.relpath(resolve_dir(ev_cwd, a), root) for a in args if not a.startswith("-")]
                adds_by_root.setdefault(root, []).extend(paths)
    for kind, ev_cwd, args in found:
        root = repo_root(ev_cwd)
        if not root:
            continue
        if kind == "commit":
            adds = adds_by_root.get(root)
            widened = adds is not None or commit_widens_scope(args)
            findings += check_commit(root, args, adds or [], widened)
        elif kind == "push":
            targets = push_targets(args, current_branch(root))
            if "main" in targets:
                findings.append((ASK, "main へ push しようとしています。" + DEPLOY_REASON))
            if "master" in targets:
                findings.append((ASK, "master へ push しようとしています。" + MASTER_REASON))
        elif kind == "merge":
            findings.append((ASK, "PR をマージしようとしています。main へのマージは本番デプロイを起動します"))
    return findings


def decide(findings: list[tuple[str, str]]) -> dict | None:
    if not findings:
        return None
    level = DENY if any(lvl == DENY for lvl, _ in findings) else ASK
    reasons: list[str] = []
    for lvl, reason in findings:
        if lvl == level and reason not in reasons:
            reasons.append(reason)
    text = " / ".join(reasons[:4])
    if level == DENY:
        text = (f"UCHI+ git guard がブロックしました: {text}。"
                "本当に必要なら理由を説明し、ユーザー自身に実行してもらってください。")
    else:
        text = f"UCHI+ git guard: 確認が必要です: {text}。"
    return {"hookSpecificOutput": {"hookEventName": "PreToolUse",
                                   "permissionDecision": level,
                                   "permissionDecisionReason": text}}


def main() -> int:
    if os.environ.get("UCHI_GIT_GUARD", "").strip().lower() in ("off", "0", "false", "no"):
        return 0
    try:
        data = json.load(sys.stdin)
    except (ValueError, OSError) as exc:
        print(f"UCHI+ git guard: hook の入力を読めませんでした ({exc})。コマンドを止めました。", file=sys.stderr)
        return 2
    if data.get("tool_name") != "Bash":
        return 0
    command = (data.get("tool_input") or {}).get("command")
    if not isinstance(command, str) or "g" not in command:
        return 0
    cwd = data.get("cwd") or os.environ.get("CLAUDE_PROJECT_DIR") or os.getcwd()
    decision = decide(analyze(command, cwd))
    if decision:
        sys.stdout.write(json.dumps(decision, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:              # fail closed: a broken guard must not wave commits through
        print(f"UCHI+ git guard: 内部エラー ({exc!r}) のためコマンドを止めました。ユーザーに伝えてください。"
              "修正するまでは .claude/settings.local.json の env に UCHI_GIT_GUARD=off を設定すると回避できます。",
              file=sys.stderr)
        sys.exit(2)
