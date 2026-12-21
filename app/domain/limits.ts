/** Limits that both the server enforces and the messages quote. */

/** Versions per text; a cost and storage guard (each version may get roasted). */
export const MAX_VERSIONS = 20;
/** Code points of the body a paid roast accepts: bounds the input tokens the owner pays for. */
export const PAID_MAX_BODY = 6_000;
/** Code points a thumbs-down's reason may have, after trimming. */
export const MAX_REASON = 500;
export const MAX_TITLE_GRAPHEMES = 100;
export const MAX_BODY_CODE_POINTS = 20_000;
