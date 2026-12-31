/** 記録へのひとことの決まり (画面とサーバーで共有する) */
export const MAX_COMMENT_LENGTH = 100;
/** 1 件の記録に付けられる数。記録のドキュメントの中に持つので、際限なく増やさない */
export const MAX_COMMENTS = 30;
/** 1 タップで送れるひとこと */
export const COMMENT_PRESETS = ['ありがとう 🙏', 'これ何？ 👀', '了解 👍'] as const;
