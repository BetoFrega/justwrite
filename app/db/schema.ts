import { sql } from "drizzle-orm";
import { type AnySQLiteColumn, check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import type { Check, CheckResult } from "~/domain/checks";
import { CATEGORIES, VERDICTS } from "../moderation/categories";
import { DEFAULT_LANGUAGE, LANGUAGES } from "../domain/language";
import type { Plan } from "~/credits/plans";
import type { Roast } from "~/roast/roast";

// Better Auth tables (user, session, account, verification). Rate limiting uses the
// Workers Rate Limiting binding, so no rateLimit table: it would write D1 per request.
// Column sets follow better-auth 1.7; the user table adds GitHub fields.

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
};

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  // The address the last sign-in confirmed, or a synthetic one ending in NO_ADDRESS.
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull(),
  image: text("image"),
  // Picked with the PT/EN buttons; null until then.
  language: text("language", { enum: LANGUAGES }),
  // Empty for who signs in with Google.
  githubLogin: text("github_login").notNull(),
  // Null when GitHub sent no valid date; a later PR denies the signup bonus then.
  githubCreatedAt: integer("github_created_at", { mode: "timestamp_ms" }),
  dailyReminder: integer("daily_reminder", { mode: "boolean" }).notNull().default(false),
  // Said yes or no to the reminder: the pages no longer offer it. A pause takes the answer back.
  reminderAnswered: integer("reminder_answered", { mode: "boolean" }).notNull().default(false),
  // Reminders sent since the last visit; the count stays while the reminder is paused.
  remindersUnseen: integer("reminders_unseen").notNull().default(0),
  ...timestamps,
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [
    index("account_user_id_idx").on(t.userId),
    // A GitHub account maps to exactly one user.
    uniqueIndex("account_provider_account_unique").on(t.providerId, t.accountId),
  ],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    ...timestamps,
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

const language = () => text("language", { enum: LANGUAGES }).notNull().default(DEFAULT_LANGUAGE);

// The daily prompt queues, one per language. A prompt is queued until the first look at a day's theme
// spends it: then it is that day's prompt and accepts texts until closes_at (72h later).
export const prompt = sqliteTable(
  "prompt",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    language: language(),
    theme: text("theme").notNull(),
    checks: text("checks", { mode: "json" }).$type<Check[]>().notNull(),
    freeConstraints: text("free_constraints", { mode: "json" }).$type<string[]>().notNull(),
    // Reserve prompts are seeded by hand and used only when no generated one is queued.
    source: text("source", { enum: ["generated", "reserve"] }).notNull(),
    status: text("status", { enum: ["queued", "spent"] }).notNull(),
    // The America/Sao_Paulo day (YYYY-MM-DD) it was spent for.
    spentDay: text("spent_day"),
    // When it was spent. Until 2026-12 a day's first submission did that, hence the name.
    firstSubmissionAt: integer("first_submission_at", { mode: "timestamp_ms" }),
    closesAt: integer("closes_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("prompt_status_idx").on(t.language, t.status, t.source, t.id),
    // One prompt a day in each language.
    uniqueIndex("prompt_language_spent_day_unique").on(t.language, t.spentDay),
    check(
      "prompt_state",
      sql`(${t.status} = 'queued' AND ${t.spentDay} IS NULL AND ${t.firstSubmissionAt} IS NULL AND ${t.closesAt} IS NULL)
        OR (${t.status} = 'spent' AND ${t.spentDay} IS NOT NULL AND ${t.firstSubmissionAt} IS NOT NULL AND ${t.closesAt} IS NOT NULL)`,
    ),
  ],
);

// One row per generation round, claimed before calling the model: caps rounds per day and language.
export const generationRound = sqliteTable(
  "generation_round",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    language: language(),
    day: text("day").notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    // Prompts the round enqueued; null until it finishes, so a crashed round counts as failed.
    enqueued: integer("enqueued"),
  },
  (t) => [index("generation_round_day_idx").on(t.language, t.day)],
);

// One text per user per prompt. title/body hold the autosaved draft. The first send sets
// first_sent_at and locks_at (24h later); after locks_at the text is read-only. published_at is
// set while the author shares a sent text: others then read its latest version that met every constraint, never the draft.
// published_as says whether they see the author's name; both are set or neither is.
// moderation: pending from a report until the owner decides, still public; hidden by the AI review until
// the owner decides; removed by the owner. kept_version is the last version the owner reviewed and kept.
export const userText = sqliteTable(
  "text",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    promptId: integer("prompt_id")
      .notNull()
      .references(() => prompt.id),
    title: text("title").notNull(),
    body: text("body").notNull(),
    firstSentAt: integer("first_sent_at", { mode: "timestamp_ms" }),
    locksAt: integer("locks_at", { mode: "timestamp_ms" }),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    publishedAs: text("published_as", { enum: ["name", "anonymous"] }),
    moderation: text("moderation", { enum: ["pending", "hidden", "removed"] }),
    keptVersion: integer("kept_version"),
    // Started under a plan: it can still be sent after the plan and the theme's 72h are over.
    startedSubscribed: integer("started_subscribed", { mode: "boolean" }).notNull().default(false),
    // Why the author wants a text taken down back up, maybe empty; null until they ask, once per takedown.
    appeal: text("appeal"),
    // Set when the writer deleted a sent text: the rows stay, empty (texts/erase.server.ts).
    erasedAt: integer("erased_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    uniqueIndex("text_user_prompt_unique").on(t.userId, t.promptId),
    index("text_prompt_published_idx").on(t.promptId, t.publishedAt),
    check(
      "text_lock_state",
      sql`(${t.firstSentAt} IS NULL AND ${t.locksAt} IS NULL) OR (${t.firstSentAt} IS NOT NULL AND ${t.locksAt} IS NOT NULL)`,
    ),
  ],
);

// Someone who gave up writing for a prompt to read what others published. For good: a user has
// a sent text or a waiver for a prompt, never both.
export const promptWaiver = sqliteTable(
  "prompt_waiver",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    promptId: integer("prompt_id")
      .notNull()
      .references(() => prompt.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.promptId] })],
);

// A reader's report of the version of a public text they read, once per version. reason is
// untrusted text, read by the owner only.
export const textReport = sqliteTable(
  "text_report",
  {
    textId: integer("text_id")
      .notNull()
      .references(() => userText.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    reason: text("reason").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.textId, t.userId, t.version] })],
);

// The AI's reading of a reported version, once per version, inserted before the call so the daily cap
// counts it. A null verdict means it did not finish. quote is a literal passage of the text.
export const textReview = sqliteTable(
  "text_review",
  {
    textId: integer("text_id")
      .notNull()
      .references(() => userText.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    verdict: text("verdict", { enum: VERDICTS }),
    category: text("category", { enum: CATEGORIES }),
    quote: text("quote"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.textId, t.version] }), index("text_review_created_idx").on(t.createdAt)],
);

// Each "Enviar" freezes a version; number 1 is the submission. checks holds the prompt's
// mechanical check results for this version, so the roast reads them as facts.
export const textVersion = sqliteTable(
  "text_version",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    textId: integer("text_id")
      .notNull()
      .references(() => userText.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    checks: text("checks", { mode: "json" }).$type<CheckResult[]>().notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [uniqueIndex("text_version_number_unique").on(t.textId, t.number)],
);

// One row per roast attempt, inserted as pending before the model call so the free quota
// counts it even while the call runs. result holds the validated roast once done. A duel's second
// version is another row with duel_of set to the attempt's row; quotas and credits count only
// rows where duel_of is null.
export const roast = sqliteTable(
  "roast",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    textVersionId: integer("text_version_id")
      .notNull()
      .references(() => textVersion.id, { onDelete: "cascade" }),
    duelOf: integer("duel_of").references((): AnySQLiteColumn => roast.id),
    model: text("model").notNull(),
    tier: text("tier", { enum: ["free", "paid"] }).notNull(),
    // failed: a paid one is refunded; refused: the text caused it (see TEXT_FAULTS), never refunded.
    status: text("status", { enum: ["pending", "done", "failed", "refused"] }).notNull(),
    result: text("result", { mode: "json" }).$type<Roast>(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("roast_text_version_idx").on(t.textVersionId),
    check("roast_result", sql`(${t.status} = 'done') = (${t.result} IS NOT NULL)`),
  ],
);

// The credit ledger: append-only, a user's balance is the sum of their entries. A bonus carries
// the GitHub account id (unique: once per GitHub account) and
// the São Paulo month it counts against; a roast debit and its refund carry the paid roast id
// (unique per reason: one debit and at most one refund per roast); a purchase, and the reversal of the
// credits still unspent when its money goes back, carry the purchase id. No cascade from user or roast:
// deleteAccount removes the entries first, and deleting a text with paid roasts fails.
export const creditEntry = sqliteTable(
  "credit_entry",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    delta: integer("delta").notNull(),
    reason: text("reason", { enum: ["bonus", "roast", "refund", "purchase", "reversal"] }).notNull(),
    // The GitHub account id, or "google:" and the Google one.
    githubAccountId: text("github_account_id").unique(),
    bonusMonth: text("bonus_month"),
    roastId: integer("roast_id").references(() => roast.id),
    purchaseId: integer("purchase_id").references(() => purchase.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    index("credit_entry_user_idx").on(t.userId),
    index("credit_entry_bonus_month_idx").on(t.bonusMonth),
    uniqueIndex("credit_entry_roast_reason_unique").on(t.roastId, t.reason),
    uniqueIndex("credit_entry_purchase_reason_unique").on(t.purchaseId, t.reason),
    check(
      "credit_entry_shape",
      sql`(${t.reason} = 'bonus' AND ${t.delta} > 0 AND ${t.githubAccountId} IS NOT NULL
            AND ${t.bonusMonth} IS NOT NULL AND ${t.roastId} IS NULL AND ${t.purchaseId} IS NULL)
        OR (${t.reason} IN ('roast', 'refund') AND ${t.delta} = (CASE ${t.reason} WHEN 'roast' THEN -1 ELSE 1 END)
            AND ${t.roastId} IS NOT NULL AND ${t.githubAccountId} IS NULL AND ${t.bonusMonth} IS NULL AND ${t.purchaseId} IS NULL)
        OR ((${t.reason} = 'purchase' AND ${t.delta} > 0 OR ${t.reason} = 'reversal' AND ${t.delta} < 0)
            AND ${t.purchaseId} IS NOT NULL AND ${t.githubAccountId} IS NULL AND ${t.bonusMonth} IS NULL AND ${t.roastId} IS NULL)`,
    ),
  ],
);

// A payment Stripe confirmed. It outlives the account (user_id turns null), because sales must stay on record.
// refund_requested: the money is owed and goes back as soon as Stripe accepts the refund.
export const purchase = sqliteTable(
  "purchase",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    paymentIntent: text("payment_intent").notNull().unique(),
    credits: integer("credits").notNull(),
    // In the smallest unit of the currency, whose code is in lower case, as Stripe writes it.
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    status: text("status", { enum: ["paid", "refund_requested", "refunded", "disputed"] }).notNull(),
    paidAt: integer("paid_at", { mode: "timestamp_ms" }).notNull(),
    // Stripe's name for it, such as pix or card. Null until learnMethods asks.
    paymentMethod: text("payment_method"),
    // What goes back to the buyer: the price of the credits they had not spent. Null while nothing does.
    refundAmount: integer("refund_amount"),
    refundRequestedAt: integer("refund_requested_at", { mode: "timestamp_ms" }),
    // The plan whose month it paid for, with no credits; null for a pack of credits.
    subscriptionId: integer("subscription_id").references((): AnySQLiteColumn => subscription.id),
  },
  (t) => [index("purchase_user_idx").on(t.userId), index("purchase_subscription_idx").on(t.subscriptionId)],
);

// A monthly plan bought through Stripe, whose id it carries. It holds until active_until, never past the month
// paid for. Kept without its user, as a purchase is.
// ends: not charged again after the month paid for. stopping: over here, and still to be canceled at Stripe.
export const subscription = sqliteTable(
  "subscription",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    stripeId: text("stripe_id").notNull().unique(),
    plan: text("plan").$type<Plan>().notNull(),
    // Roasts a day beyond the free one, as they were sold.
    daily: integer("daily").notNull(),
    status: text("status", { enum: ["renews", "ends", "stopping", "ended"] }).notNull(),
    // The last month paid for.
    paidFrom: integer("paid_from", { mode: "timestamp_ms" }).notNull(),
    paidUntil: integer("paid_until", { mode: "timestamp_ms" }).notNull(),
    activeUntil: integer("active_until", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("subscription_user_idx").on(t.userId)],
);

// What is left of a deleted account, one row per login it had: signing up again with that login brings no
// second bonus (bonus_month: when it was granted), and no free roast on a day it already had one.
export const deletedAccount = sqliteTable("deleted_account", {
  // As in credit_entry.github_account_id.
  accountKey: text("account_key").primaryKey(),
  bonusMonth: text("bonus_month"),
  // Free roasts asked for on the São Paulo day of deleted_at. They still count toward that day's cap.
  freeRoasts: integer("free_roasts").notNull(),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }).notNull(),
});

// The text's author picks one version of a duel, once: duel_id is the attempt's roast row,
// chosen_id that row or its duel_of row. Tallied by roast.model (docs/arena.md).
export const duelVote = sqliteTable("duel_vote", {
  duelId: integer("duel_id")
    .primaryKey()
    .references(() => roast.id, { onDelete: "cascade" }),
  chosenId: integer("chosen_id")
    .notNull()
    .references(() => roast.id, { onDelete: "cascade" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

// The text's author's thumbs-down on one finished roast (a duel's version included), once, with
// why. reason is untrusted text: read by the owner only (docs/arena.md), never sent to a model.
export const roastFeedback = sqliteTable("roast_feedback", {
  roastId: integer("roast_id")
    .primaryKey()
    .references(() => roast.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});
