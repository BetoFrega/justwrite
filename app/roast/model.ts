import { workersAiModel } from "~/ai/model";
import type { RoastRequest } from "./roast";

/** One roast call. Tests pass a fake. */
export type RoastModel = (request: RoastRequest) => Promise<string>;

/** A roast takes seconds; a call still open after this is abandoned and counts as failed. */
export const ROAST_TIMEOUT_MS = 60_000;

/** Both tiers: the app's model, reasoning off (the answer needs no plan, and it would eat the token cap). */
export const roastModel =
  (ai: Ai): RoastModel =>
  async ({ system, user, schema, maxTokens }) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Raced as well as aborted: the call fails at the deadline even if the binding ignores the signal.
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const timeout = new Error("roast: timed out");
        controller.abort(timeout);
        reject(timeout);
      }, ROAST_TIMEOUT_MS);
    });
    const call = workersAiModel(ai)({
      purpose: "roast",
      system,
      user,
      schema,
      maxTokens,
      reasoning: false,
      signal: controller.signal,
    });
    try {
      return await Promise.race([call, deadline]);
    } finally {
      clearTimeout(timer);
    }
  };
