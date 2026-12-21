import { DurableObject } from "cloudflare:workers";

import { GENERATION_MODEL, workersAiModel } from "~/ai/model";
import type { Language } from "~/domain/language";
import { cycleRunner } from "~/prompts/generation.server";

/** One object per language, named after it. Unreachable from the internet: only code holding the PROMPT_GENERATOR binding can address it. */
export class PromptGenerator extends DurableObject<Env> {
  private runCycle?: ReturnType<typeof cycleRunner>;

  /**
   * Returns at once: the cycle runs under this object's waitUntil (up to 15 minutes), not the
   * caller's 30 seconds. One cycle at a time per language: a call while one runs does nothing.
   */
  generate(language: Language): void {
    this.runCycle ??= cycleRunner(this.env.DB, workersAiModel(this.env.AI, GENERATION_MODEL), language);
    const cycle = this.runCycle(new Date());
    if (cycle) this.ctx.waitUntil(cycle);
  }
}
