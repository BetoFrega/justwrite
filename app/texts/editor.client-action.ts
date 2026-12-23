import { isRouteErrorResponse, type ShouldRevalidateFunctionArgs } from "react-router";

import type { ErrorCode } from "~/ui/strings";

/** Answers made in the browser or without a session: loading the page again could only take the editor away. */
const KEEP_PAGE: ErrorCode[] = ["not_sent", "not_saved", "roast_unknown", "signed_out"];

/**
 * Runs the server's action; when it cannot be reached or breaks, answers with `failed` in place of
 * the error page, which would take the editor and its text away. Redirects and refusals (4xx) pass.
 */
export async function orKeepEditor<T, F>(serverAction: () => Promise<T>, failed: () => F): Promise<T | F> {
  try {
    return await serverAction();
  } catch (error) {
    if (error instanceof Response || (isRouteErrorResponse(error) && error.status < 500)) throw error;
    return failed();
  }
}

export function keepsPage({ actionResult }: Pick<ShouldRevalidateFunctionArgs, "actionResult">): boolean {
  const answer = actionResult?.result ?? actionResult?.outcome;
  return KEEP_PAGE.includes(answer?.error);
}
