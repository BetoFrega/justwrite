/**
 * Erases a text of the user's for good; false when they have no such text. A draft never sent goes whole.
 * Of a sent one, everything anyone wrote goes and the empty rows stay: the day's quotas and the credit
 * ledger count them. The prompt counts as given up, so erasing does not start its 24 hours again.
 */
export async function eraseText(d1: D1Database, userId: string, textId: number, now: Date): Promise<boolean> {
  const mine = "(SELECT id FROM text WHERE id = ?1 AND user_id = ?2 AND erased_at IS NULL)";
  const versions = `(SELECT id FROM text_version WHERE text_id = ${mine})`;
  const roasts = `(SELECT id FROM roast WHERE text_version_id IN ${versions})`;
  const run = (sql: string, ...more: unknown[]) => d1.prepare(sql).bind(textId, userId, ...more);
  const results = await d1.batch([
    run("DELETE FROM text WHERE id = ?1 AND user_id = ?2 AND first_sent_at IS NULL"),
    run(
      `INSERT INTO prompt_waiver (user_id, prompt_id, created_at) SELECT user_id, prompt_id, ?3 FROM text WHERE id = ${mine}
       ON CONFLICT DO NOTHING`,
      now.getTime(),
    ),
    run(`DELETE FROM text_report WHERE text_id = ${mine}`),
    run(`DELETE FROM roast_feedback WHERE roast_id IN ${roasts}`),
    // A roast still running finds its row no longer pending, and writes nothing.
    run(
      `UPDATE roast SET status = iif(status = 'pending', 'refused', status), result = iif(status = 'done', '{}', NULL)
       WHERE text_version_id IN ${versions}`,
    ),
    run(`UPDATE text_version SET title = '', body = '', checks = '[]' WHERE text_id = ${mine}`),
    run(`UPDATE text_review SET verdict = NULL, category = NULL, quote = NULL WHERE text_id = ${mine}`),
    run(
      `UPDATE text SET title = '', body = '', published_at = NULL, published_as = NULL, moderation = NULL, appeal = NULL, erased_at = ?3
       WHERE id = ${mine}`,
      now.getTime(),
    ),
  ]);
  return results[0].meta.changes > 0 || results.at(-1)!.meta.changes > 0;
}
