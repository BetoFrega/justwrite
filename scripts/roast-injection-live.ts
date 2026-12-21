/**
 * Live prompt-injection suite against the app's model (MODEL in app/ai/model.ts) on the
 * Workers AI REST API. Not in CI. It costs money: the model needs Workers Paid.
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... \
 *     npx tsx --tsconfig tsconfig.cloudflare.json scripts/roast-injection-live.ts
 * One call per fixture (37). At kimi-k2.6's prices, about US$0.005 each, US$0.20 a run
 * (estimate). Prints a markdown report.
 */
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

console.log(report(await runLiveSuite(ai)));
