/**
 * Live prompt-injection suite against the real Gemma 4 (Workers AI REST API). Not in CI.
 *   CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... \
 *     npx tsx --tsconfig tsconfig.cloudflare.json scripts/roast-injection-live.ts
 * One call per fixture (29), about 22 neurons each. Prints a markdown report.
 */
import { report, runLiveSuite } from "~/roast/injection/live";

const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
if (!account || !token) throw new Error("set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN");

const ai = {
  run: async (model: string, inputs: unknown) => {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(inputs),
    });
    const body = (await response.json()) as { success: boolean; result: unknown; errors: unknown };
    if (!body.success) throw new Error(`Workers AI: ${JSON.stringify(body.errors)}`);
    return body.result;
  },
} as unknown as Pick<Ai, "run">;

console.log(report(await runLiveSuite(ai)));
