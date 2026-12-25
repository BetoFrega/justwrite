/** Limits that both the server enforces and the messages quote. */

/** Versions per text; a cost and storage guard (each version may get roasted). */
export const MAX_VERSIONS = 20;
/** Code points of the body a paid roast accepts: bounds the input tokens the owner pays for. */
export const PAID_MAX_BODY = 6_000;
/** Paid attempts per user in any hour, across all their texts, failed ones included: bounds what a stolen session can spend. */
export const PAID_ROASTS_PER_HOUR = 5;
/** Code points the reason of a thumbs-down or a report may have, after trimming. */
export const MAX_REASON = 500;
export const MAX_TITLE_GRAPHEMES = 100;
/** One grapheme can hide an unbounded ZWJ chain, so the title also has a code point cap. */
export const MAX_TITLE_CODE_POINTS = 1000;
export const MAX_BODY_CODE_POINTS = 20_000;
