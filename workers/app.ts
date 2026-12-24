import { createRequestHandler, RouterContextProvider } from "react-router";

import { envContext, executionContext, nonceContext } from "~/context";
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
    const nonce = newNonce();
    context.set(nonceContext, nonce);
    return withSecurityHeaders(await requestHandler(request, context), nonce, { dev: import.meta.env.DEV });
  },
  /** The daily reminder: the cron in wrangler.jsonc. */
  scheduled(_event, env, ctx) {
    ctx.waitUntil(sendReminders(env, new Date()));
  },
} satisfies ExportedHandler<Env>;
