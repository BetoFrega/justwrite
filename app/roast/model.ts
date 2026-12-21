import { workersAiModel } from "~/ai/model";
import type { RoastRequest } from "./roast";

/** One roast call, abandoned after timeoutMs. Tests pass a fake. */
export type RoastModel = (request: RoastRequest, timeoutMs: number) => Promise<string>;

/** A roast takes seconds; a roast still open after this, repair included, is abandoned and counts as failed. */
export const ROAST_TIMEOUT_MS = 60_000;

/** Both tiers: the model the request names. */
export const roastModel =
  (ai: Ai): RoastModel =>
  async ({ model, system, user, schema, maxTokens, followUp }, timeoutMs) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Raced as well as aborted: the call fails at the deadline even if the binding ignores the signal.
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const timeout = new Error("roast: timed out");
        controller.abort(timeout);
        reject(timeout);
      }, timeoutMs);
    });
    const call = workersAiModel(ai, model)({
      purpose: "roast",
      system,
      user,
      schema,
      maxTokens,
      followUp,
      signal: controller.signal,
    });
    try {
      return await Promise.race([call, deadline]);
    } finally {
      clearTimeout(timer);
    }
  };
