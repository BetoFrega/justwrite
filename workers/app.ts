import { createRequestHandler, RouterContextProvider } from "react-router";

import { countryContext, envContext, executionContext, nonceContext } from "~/context";
import { retryRefunds } from "~/credits/purchases.server";
import { stopOwed } from "~/credits/subscriptions.server";
import { LANGUAGES } from "~/domain/language";
import { refillQueueInBackground } from "~/prompts/generation.server";
import { sendReminders } from "~/reminder/reminder.server";
import { newNonce, withSecurityHeaders } from "./security-headers";

export { PromptGenerator } from "./prompt-generator";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request, env, ctx) {
    const context = new RouterContextProvider();
    context.set(envContext, env);
    context.set(executionContext, ctx);
    // In dev the country is made up.
    if (!import.meta.env.DEV) context.set(countryContext, (request.cf?.country as string | undefined) ?? null);
    const nonce = newNonce();
    context.set(nonceContext, nonce);
    return withSecurityHeaders(await requestHandler(request, context), nonce, { dev: import.meta.env.DEV });
  },
  /** Plans still to cancel, refunds still owed and the daily reminder: the cron in wrangler.jsonc. It spends the day's themes when nobody has come yet. */
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(stopOwed(env).then(() => retryRefunds(env)));
    await sendReminders(env, new Date());
    for (const language of LANGUAGES) refillQueueInBackground(env, ctx, language);
  },
} satisfies ExportedHandler<Env>;
