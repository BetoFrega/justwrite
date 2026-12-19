import { DurableObject } from "cloudflare:workers";

import { opusThroughGateway } from "~/prompts/ai.server";
import { cycleRunner } from "~/prompts/generation.server";

/** Unreachable from the internet: only code holding the PROMPT_GENERATOR binding can address it. */
export class PromptGenerator extends DurableObject<Env> {
  private readonly runCycle = cycleRunner(this.env.DB, opusThroughGateway(this.env.AI));

  /**
   * Returns at once: the cycle runs under this object's waitUntil (up to 15 minutes), not the
   * caller's 30 seconds. One cycle at a time, globally: a call while one runs does nothing.
   */
  generate(): void {
    const cycle = this.runCycle(new Date());
    if (cycle) this.ctx.waitUntil(cycle);
  }
}
