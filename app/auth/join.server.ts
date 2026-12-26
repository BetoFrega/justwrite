/** Nothing but the welcome credits and drafts left empty: no other text, waiver, report, subscription or other credit entry (user id: ?1). */
const UNUSED = `NOT EXISTS (SELECT 1 FROM text WHERE user_id = ?1 AND (first_sent_at IS NOT NULL OR title || body <> ''))
  AND NOT EXISTS (SELECT 1 FROM prompt_waiver WHERE user_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM text_report WHERE user_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM subscription WHERE user_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM credit_entry WHERE user_id = ?1 AND reason <> 'bonus')`;

/** The user a provider account signs in. */
export const userWith = (d1: D1Database, provider: string, accountId: string) =>
  d1
    .prepare("SELECT user_id AS id FROM account WHERE provider_id = ?1 AND account_id = ?2")
    .bind(provider, accountId)
    .first<string>("id");

/** Whether this user signs in to the provider with accounts of theirs, but not with this one. */
export async function usesAnother(d1: D1Database, userId: string, provider: string, accountId: string): Promise<boolean> {
  const { results } = await d1
    .prepare("SELECT account_id AS id FROM account WHERE user_id = ?1 AND provider_id = ?2")
    .bind(userId, provider)
    .all<{ id: string }>();
  return results.length > 0 && !results.some(({ id }) => id === accountId);
}

/**
 * Joins two accounts of one person, who must have proved to own both. The unused one is deleted, welcome
 * credits included, and its logins and sessions open the other; `a` goes when neither was used. False, with
 * nothing changed, when both were used.
 */
export async function joinUsers(d1: D1Database, a: string, b: string): Promise<boolean> {
  const absorb = async (unused: string, kept: string) => {
    // A D1 batch is a transaction: all of it happens or none.
    const [logins] = await d1.batch([
      d1.prepare(`UPDATE account SET user_id = ?2 WHERE user_id = ?1 AND ${UNUSED}`).bind(unused, kept),
      d1.prepare(`UPDATE session SET user_id = ?2 WHERE user_id = ?1 AND ${UNUSED}`).bind(unused, kept),
      d1.prepare(`DELETE FROM credit_entry WHERE user_id = ?1 AND ${UNUSED}`).bind(unused),
      d1.prepare(`DELETE FROM user WHERE id = ?1 AND ${UNUSED}`).bind(unused),
    ]);
    return logins.meta.changes > 0;
  };
  return (await absorb(a, b)) || absorb(b, a);
}
