import { createRequestHandler, RouterContextProvider } from "react-router";

import { envContext, executionContext } from "~/context";
import { withSecurityHeaders } from "./security-headers";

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
    return withSecurityHeaders(await requestHandler(request, context));
  },
} satisfies ExportedHandler<Env>;
