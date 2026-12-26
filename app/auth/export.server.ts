import type { Roast } from "~/roast/roast";

type Row = Record<string, unknown>;

/** Everything stored about a user, for them to download. Reports on their texts show no reporter. */
export async function exportData(d1: D1Database, userId: string) {
  const all = (sql: string) => d1.prepare(sql).bind(userId);
  // Dates are stored in milliseconds; a reader of the file gets them in ISO 8601.
  const date = (column: string) => `strftime('%Y-%m-%dT%H:%M:%SZ', ${column} / 1000, 'unixepoch')`;
  const results = await d1.batch<Row>([
    all(
      `SELECT name, language, github_login AS githubLogin, ${date("github_created_at")} AS githubCreatedAt,
         email, daily_reminder AS dailyReminder, reminder_answered AS reminderAnswered, reminders_unseen AS remindersSinceLastVisit, ${date("created_at")} AS createdAt FROM user WHERE id = ?1`,
    ),
    all(`SELECT provider_id AS provider, account_id AS accountId, ${date("created_at")} AS connectedAt FROM account WHERE user_id = ?1`),
    all(
      `SELECT t.started_subscribed AS startedAsSubscriber, t.id, p.theme, t.title, t.body, ${date("t.first_sent_at")} AS firstSentAt, ${date("t.published_at")} AS publishedAt,
         t.published_as AS publishedAs, t.moderation, t.appeal, ${date("t.erased_at")} AS erasedAt
       FROM text t JOIN prompt p ON p.id = t.prompt_id WHERE t.user_id = ?1 ORDER BY t.id`,
    ),
    all(
      `SELECT v.text_id AS textId, v.number, v.title, v.body, v.checks, ${date("v.created_at")} AS sentAt
       FROM text_version v JOIN text t ON t.id = v.text_id WHERE t.user_id = ?1 ORDER BY v.id`,
    ),
    all(
      `SELECT r.id, v.text_id AS textId, v.number AS version, r.model, r.tier, r.status, r.result,
         f.reason AS yourComment, dv.chosen_id = r.id AS youPreferredIt, ${date("r.created_at")} AS askedAt
       FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
         LEFT JOIN roast_feedback f ON f.roast_id = r.id LEFT JOIN duel_vote dv ON dv.duel_id = coalesce(r.duel_of, r.id)
       WHERE t.user_id = ?1 ORDER BY r.id`,
    ),
    all(
      `SELECT delta, reason, roast_id AS roastId, purchase_id AS purchaseId, ${date("created_at")} AS at
       FROM credit_entry WHERE user_id = ?1 ORDER BY id`,
    ),
    all(
      `SELECT id, credits, amount AS amountInCents, currency, status, refund_amount AS refundInCents, payment_method AS paymentMethod, payment_intent AS stripePayment, ${date("paid_at")} AS paidAt,
         ${date("refund_requested_at")} AS refundRequestedAt
       FROM purchase WHERE user_id = ?1 ORDER BY id`,
    ),
    all(
      `SELECT plan, daily AS roastsPerDay, status, stripe_id AS stripeSubscription, ${date("created_at")} AS startedAt, ${date("paid_from")} AS paidFrom,
         ${date("paid_until")} AS paidUntil, ${date("active_until")} AS activeUntil
       FROM subscription WHERE user_id = ?1 ORDER BY id`,
    ),
    all(`SELECT p.theme, ${date("w.created_at")} AS at FROM prompt_waiver w JOIN prompt p ON p.id = w.prompt_id WHERE w.user_id = ?1`),
    all(`SELECT text_id AS textId, version, reason, ${date("created_at")} AS at FROM text_report WHERE user_id = ?1`),
    all(
      `SELECT r.text_id AS textId, r.version, r.verdict, r.category, r.quote, ${date("r.created_at")} AS at
       FROM text_review r JOIN text t ON t.id = r.text_id WHERE t.user_id = ?1`,
    ),
    all(`SELECT ${date("created_at")} AS signedInAt, ${date("expires_at")} AS expiresAt FROM session WHERE user_id = ?1`),
  ]);
  const [[account], logins, texts, versions, roasts, credits, purchases, subscriptions, themesGivenUp, reportsSent, automatedReviews, sessions] =
    results.map((r) => r.results);
  return {
    account,
    logins,
    texts,
    versions: versions.map((v) => ({ ...v, checks: JSON.parse(v.checks as string) as unknown })),
    roasts: roasts.map((r) => ({ ...r, result: JSON.parse((r.result as string | null) ?? "null") as Roast | null })),
    credits,
    purchases,
    subscriptions,
    themesGivenUp,
    reportsSent,
    automatedReviews,
    sessions,
  };
}
