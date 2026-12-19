import { DurableObject } from "cloudflare:workers";

import { opusThroughGateway } from "~/prompts/ai.server";
import { runGenerationCycle } from "~/prompts/generation.server";

/** Unreachable from the internet: only code holding the PROMPT_GENERATOR binding can address it. */
export class PromptGenerator extends DurableObject<Env> {
  private running: Promise<void> | undefined;

  /**
   * Returns at once: the cycle runs under this object's waitUntil (up to 15 minutes), not the
   * caller's 30 seconds. One cycle at a time, globally: a call while one runs does nothing.
   */
  generate(): void {
    if (this.running) return;
    const model = opusThroughGateway(this.env.AI);
    this.running = runGenerationCycle(this.env.DB, model, new Date()).finally(() => {
      this.running = undefined;
    });
    this.ctx.waitUntil(this.running);
  }
}
