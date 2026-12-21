/**
 * Live prompt-injection suite against every roast model (ROAST_MODELS in app/ai/model.ts), on the
 * Workers AI REST API and, for Sonnet, AI Gateway with the Anthropic key stored there. Not in CI.
 * It costs money: the open models need Workers Paid. The token needs Workers AI and AI Gateway Run.
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... \
 *     npx tsx --tsconfig tsconfig.cloudflare.json scripts/roast-injection-live.ts
 * One call per fixture (37) per model, up to 4,000 output tokens each: at most about US$0.75 a
 * run for glm-5.3, US$0.20 for DeepSeek and US$1.85 for Sonnet (estimate). Prints a markdown report per model.
 */
import { ROAST_MODELS } from "~/ai/model";
import { report, runLiveSuite } from "~/roast/injection/live";

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!account || !token) throw new Error("set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");

const ai = {
  run: async (model: string, inputs: unknown, options?: { signal?: AbortSignal }) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(inputs),
      signal: options?.signal,
    });
    const body = (await response.json()) as { success: boolean; result: unknown; errors: unknown };
    if (!body.success) throw new Error(`Workers AI: ${JSON.stringify(body.errors)}`);
    return body.result;
  },
  // What the binding's gateway().run() sends: a list with the one request.
  gateway: (id: string) => ({
    run: (request: unknown, options?: { signal?: AbortSignal }) =>
      fetch(`https://gateway.ai.cloudflare.com/v1/${account}/${id}`, {
        method: "POST",
        headers: { "cf-aig-authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify([request]),
        signal: options?.signal,
      }),
  }),
} as unknown as Pick<Ai, "run" | "gateway">;

for (const model of ROAST_MODELS) console.log(`## ${model}\n\n${report(await runLiveSuite(ai, model))}\n`);
