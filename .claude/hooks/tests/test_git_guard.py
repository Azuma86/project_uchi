"""Tests for .claude/hooks/git_guard.py.  Run: python3 -m unittest discover -s .claude/hooks/tests

Secret-looking fixtures are assembled at runtime so that this file never trips the guard itself.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest

HOOK = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "git_guard.py")
sys.path.insert(0, os.path.dirname(HOOK))
import git_guard  # noqa: E402

PEM = "-----BEGIN " + "PRIVATE KEY-----\nMIIEv...\n-----END " + "PRIVATE KEY-----\n"
SA_JSON = '{"type": "service_account", "private' + '_key_id": "' + "0a" * 20 + '"}\n'
DOC_EXAMPLE = '`{"type":"service_account","private' + '_key":"-----BEGIN ' + 'PRIVATE KEY..."}`\n'
GH_TOKEN = "gh" + "p_" + "a" * 36
API_KEY = "AI" + "za" + "B" * 35


def run(*args: str, cwd: str) -> None:
    subprocess.run(args, cwd=cwd, check=True, capture_output=True)


class RepoTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = os.path.realpath(self.tmp.name)
        run("git", "init", "-q", "-b", "feat/x", cwd=self.root)
        run("git", "config", "user.email", "t@example.com", cwd=self.root)
        run("git", "config", "user.name", "t", cwd=self.root)
        self.write(".gitignore", ".env.local\n")
        self.write("README.md", "hello\n")
        run("git", "add", ".", cwd=self.root)
        run("git", "commit", "-q", "-m", "init", cwd=self.root)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write(self, rel: str, text: str) -> None:
        path = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text)

    def decision(self, command: str, cwd: str | None = None) -> str | None:
        result = git_guard.decide(git_guard.analyze(command, cwd or self.root))
        return result["hookSpecificOutput"]["permissionDecision"] if result else None


class CommitTests(RepoTest):
    def test_clean_commit_is_silent(self) -> None:
        self.write("src/a.ts", "export const a = 1;\n")
        run("git", "add", "src/a.ts", cwd=self.root)
        self.assertIsNone(self.decision('git commit -m "feat: a"'))

    def test_staged_secret_file_is_denied(self) -> None:
        self.write("infra/terraform/terraform.tfvars", 'project = "x"\n')
        run("git", "add", "infra/terraform/terraform.tfvars", cwd=self.root)
        self.assertEqual(self.decision("git commit -m x"), "deny")

    def test_example_files_are_allowed(self) -> None:
        self.write(".env.example", "FIREBASE_API_KEY=\n")
        self.write("infra/terraform/terraform.tfvars.example", 'project = "x"\n')
        run("git", "add", ".", cwd=self.root)
        self.assertIsNone(self.decision("git commit -m x"))

    def test_add_all_then_commit_sees_untracked_secret_file(self) -> None:
        self.write("gcp-credentials.json", "{}\n")
        self.assertEqual(self.decision("git add -A && git commit -m x"), "deny")

    def test_ignored_files_are_not_reported_for_add_all(self) -> None:
        self.write(".env.local", "SECRET=1\n")
        self.assertIsNone(self.decision("git add . && git commit -m x"))

    def test_force_added_ignored_secret_is_denied(self) -> None:
        self.write(".env.local", "SECRET=1\n")
        self.assertEqual(self.decision("git add -f .env.local && git commit -m x"), "deny")

    def test_staged_private_key_text_is_denied(self) -> None:
        self.write("src/key.ts", f"const k = `{PEM}`;\n")
        run("git", "add", "src/key.ts", cwd=self.root)
        self.assertEqual(self.decision("git commit -m x"), "deny")

    def test_service_account_json_text_is_denied(self) -> None:
        self.write("scripts/creds.json", SA_JSON)
        run("git", "add", "scripts/creds.json", cwd=self.root)
        self.assertEqual(self.decision("git commit -m x"), "deny")

    def test_commit_all_scans_unstaged_tracked_changes(self) -> None:
        self.write("README.md", f"token {GH_TOKEN}\n")
        self.assertIsNone(self.decision("git commit -m x"))           # nothing staged
        self.assertEqual(self.decision("git commit -am x"), "deny")    # -a takes it from the tree

    def test_message_value_is_not_mistaken_for_flags(self) -> None:
        self.write("README.md", f"token {GH_TOKEN}\n")
        self.assertIsNone(self.decision("git commit -m all"))
        self.assertIsNone(self.decision("git commit --message all"))

    def test_truncated_example_in_docs_is_allowed(self) -> None:
        self.write("docs/notes.md", DOC_EXAMPLE)
        run("git", "add", "docs/notes.md", cwd=self.root)
        self.assertIsNone(self.decision("git commit -m x"))

    def test_api_key_asks(self) -> None:
        self.write("src/config.ts", f'export const key = "{API_KEY}";\n')
        run("git", "add", "src/config.ts", cwd=self.root)
        self.assertEqual(self.decision("git commit -m x"), "ask")

    def test_commit_on_main_asks(self) -> None:
        run("git", "switch", "-q", "-c", "main", cwd=self.root)
        self.write("src/a.ts", "x\n")
        run("git", "add", "src/a.ts", cwd=self.root)
        self.assertEqual(self.decision("git commit -m x"), "ask")

    def test_nested_shell_and_git_dash_c(self) -> None:
        self.write("id_rsa", "x\n")
        run("git", "add", "id_rsa", cwd=self.root)
        self.assertEqual(self.decision("bash -lc 'git commit -m x'"), "deny")
        self.assertEqual(self.decision(f"git -C {self.root} commit -m x", cwd="/"), "deny")
        self.assertEqual(self.decision(f"cd {self.root} && git commit -m x", cwd="/"), "deny")

    def test_outside_a_repository_is_silent(self) -> None:
        with tempfile.TemporaryDirectory() as other:
            self.assertIsNone(self.decision("git commit -m x", cwd=other))


class PushTests(RepoTest):
    def test_feature_branch_push_is_silent(self) -> None:
        self.assertIsNone(self.decision("git push -u origin feat/x"))
        self.assertIsNone(self.decision("git push"))

    def test_push_to_main_asks(self) -> None:
        self.assertEqual(self.decision("git push origin main"), "ask")
        self.assertEqual(self.decision("git push origin HEAD:main"), "ask")
        self.assertEqual(self.decision("git push origin feat/x:refs/heads/main"), "ask")
        self.assertEqual(self.decision("git push --all origin"), "ask")

    def test_plain_push_from_main_asks(self) -> None:
        run("git", "switch", "-q", "-c", "main", cwd=self.root)
        self.assertEqual(self.decision("git push"), "ask")
        self.assertEqual(self.decision("git push origin HEAD"), "ask")

    def test_push_to_master_asks(self) -> None:
        self.assertEqual(self.decision("git push origin master"), "ask")

    def test_gh_pr_merge_asks(self) -> None:
        self.assertEqual(self.decision("gh pr merge 12 --squash"), "ask")

    def test_unrelated_commands_are_silent(self) -> None:
        self.assertIsNone(self.decision("git status && git log --oneline -5"))
        self.assertIsNone(self.decision("echo 'unbalanced"))


class HookProcessTests(RepoTest):
    def invoke(self, payload: dict, env: dict | None = None) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, HOOK], input=json.dumps(payload), text=True,
                              capture_output=True, env={**os.environ, **(env or {})})

    def test_end_to_end_deny_output(self) -> None:
        self.write("service-account.json", "{}\n")
        run("git", "add", "service-account.json", cwd=self.root)
        proc = self.invoke({"tool_name": "Bash", "cwd": self.root,
                            "tool_input": {"command": "git commit -m x"}})
        self.assertEqual(proc.returncode, 0)
        out = json.loads(proc.stdout)["hookSpecificOutput"]
        self.assertEqual(out["permissionDecision"], "deny")
        self.assertIn("service-account.json", out["permissionDecisionReason"])

    def test_opt_out(self) -> None:
        self.write("service-account.json", "{}\n")
        run("git", "add", "service-account.json", cwd=self.root)
        proc = self.invoke({"tool_name": "Bash", "cwd": self.root,
                            "tool_input": {"command": "git commit -m x"}}, env={"UCHI_GIT_GUARD": "off"})
        self.assertEqual((proc.returncode, proc.stdout), (0, ""))

    def test_bad_input_fails_closed(self) -> None:
        proc = subprocess.run([sys.executable, HOOK], input="not json", text=True, capture_output=True)
        self.assertEqual(proc.returncode, 2)

    def test_other_tools_are_ignored(self) -> None:
        proc = self.invoke({"tool_name": "Read", "tool_input": {"file_path": "x"}})
        self.assertEqual((proc.returncode, proc.stdout), (0, ""))


class SelfScanTests(unittest.TestCase):
    def test_guard_and_tests_do_not_match_their_own_patterns(self) -> None:
        for path in (HOOK, os.path.abspath(__file__)):
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
            findings: list = []
            git_guard.scan_text(text, path, findings)
            self.assertEqual(findings, [], path)


if __name__ == "__main__":
    unittest.main()
