import { createRequestHandler, RouterContextProvider } from "react-router";

import { envContext } from "~/context";

export { PromptGenerator } from "./prompt-generator";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request, env) {
    const context = new RouterContextProvider();
    context.set(envContext, env);
    return requestHandler(request, context);
  },
} satisfies ExportedHandler<Env>;
