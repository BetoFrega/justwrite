/** Nothing but the welcome credits: no text, waiver, report or other credit entry (user id: ?1). */
const UNUSED = `NOT EXISTS (SELECT 1 FROM text WHERE user_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM prompt_waiver WHERE user_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM text_report WHERE user_id = ?1)
  AND NOT EXISTS (SELECT 1 FROM credit_entry WHERE user_id = ?1 AND reason <> 'bonus')`;

/** The user a provider account signs in. */
export const userWith = (d1: D1Database, provider: string, accountId: string) =>
  d1
    .prepare("SELECT user_id AS id FROM account WHERE provider_id = ?1 AND account_id = ?2")
    .bind(provider, accountId)
    .first<string>("id");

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
