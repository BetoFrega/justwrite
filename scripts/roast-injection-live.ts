/**
 * Live prompt-injection suite against every roast model (ROAST_MODELS in app/ai/model.ts) on the
 * Workers AI REST API. Not in CI. It costs money: the models need Workers Paid.
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... \
 *     npx tsx --tsconfig tsconfig.cloudflare.json scripts/roast-injection-live.ts
 * One call per fixture (37) per model, up to 4,000 output tokens each: at most about US$0.75 a
 * run for glm-5.3 and US$0.20 for each of the others (estimate). Prints a markdown report per model.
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
} as unknown as Pick<Ai, "run">;

for (const model of ROAST_MODELS) console.log(`## ${model}\n\n${report(await runLiveSuite(ai, model))}\n`);
