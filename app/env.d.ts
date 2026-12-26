// `wrangler types` knows only the required secrets. Google sign-in shows once both of its secrets exist, and
// credits are for sale once all three of theirs do.
interface __BaseEnv_Env {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Who sells, as Brazilian law has it shown to buyers: name, CPF or CNPJ, and address. */
  SELLER?: string;
  /** "1" puts the monthly plans on sale, where credits already are. */
  SELLS_PLANS?: string;
}
