/** abuse: clear enough to hide the text. unclear and fine: it stays up until the owner decides. */
export const VERDICTS = ["abuse", "unclear", "fine"] as const;
export type Verdict = (typeof VERDICTS)[number];
export const CATEGORIES = ["minors", "hate", "threat", "personal_data", "self_harm", "spam", "none"] as const;
export type Category = (typeof CATEGORIES)[number];
