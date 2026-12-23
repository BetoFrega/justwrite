import { SONNET, type TextModel, textModel } from "~/ai/model";
import type { Language } from "~/domain/language";
import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";
import { parseReview, reviewRequest } from "./review";

/** AI reviews per São Paulo day, across all users: a kill switch on what the owner pays. Past it, only the owner reviews. */
export const REVIEWS_PER_DAY = 50;
/** Workers end waitUntil work 30 s after the response. */
const REVIEW_TIMEOUT_MS = 25_000;

const log = (event: string, data: object) => console.log(JSON.stringify({ event, ...data }));

/** Only Sonnet: the one model tried on this review. When its call fails, the owner still has the text on their list. */
export const reviewModel = (ai: Ai): TextModel => textModel(ai, SONNET);

/**
 * Has a model read a reported version, once per version, and hides the text only on clear abuse and
 * only while the owner has not decided. On any failure the text stays up, waiting for the owner.
 * Logs carry ids and verdicts, never the text.
 */
export async function reviewReported(
  d1: D1Database,
  model: TextModel,
  ref: { textId: number; version: number },
  now: Date,
): Promise<void> {
  // One statement, so concurrent reports neither pay twice nor go past the day's cap.
  const claimed = await d1
    .prepare(
      `INSERT INTO text_review (text_id, version, created_at)
       SELECT t.id, ?2, ?3 FROM text t WHERE t.id = ?1 AND t.moderation = 'pending'
         AND (SELECT count(*) FROM text_review WHERE created_at >= ?4) < ?5
       ON CONFLICT DO NOTHING`,
    )
    .bind(ref.textId, ref.version, now.getTime(), saoPauloMidnight(saoPauloDay(now)), REVIEWS_PER_DAY)
    .run();
  if (claimed.meta.changes === 0) return;
  const piece = await d1
    .prepare(
      `SELECT v.title, v.body, p.language FROM text_version v JOIN text t ON t.id = v.text_id
       JOIN prompt p ON p.id = t.prompt_id WHERE t.id = ?1 AND v.number = ?2`,
    )
    .bind(ref.textId, ref.version)
    .first<{ title: string; body: string; language: Language }>();
  let review;
  try {
    const signal = AbortSignal.timeout(REVIEW_TIMEOUT_MS);
    review = parseReview(await model({ ...reviewRequest(piece!), signal }), piece!);
  } catch (error) {
    return log("review_failed", { ...ref, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
  }
  if (!review) return log("review_failed", { ...ref, error: "bad answer" });
  await d1.batch([
    d1
      .prepare(
        // The writer may have deleted the text meanwhile: then nothing about it is kept.
        `UPDATE text_review SET verdict = ?3, category = ?4, quote = ?5 WHERE text_id = ?1 AND version = ?2
           AND EXISTS (SELECT 1 FROM text WHERE id = ?1 AND erased_at IS NULL)`,
      )
      .bind(ref.textId, ref.version, review.verdict, review.category, review.quote),
    d1
      .prepare(
        `UPDATE text SET moderation = 'hidden' WHERE id = ?1 AND moderation = 'pending' AND ?3 = 'abuse'
           AND ?2 > coalesce(kept_version, 0)`,
      )
      .bind(ref.textId, ref.version, review.verdict),
  ]);
  log("review_done", { ...ref, verdict: review.verdict, category: review.category });
}
