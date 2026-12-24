/** What one purchase brings, and its price in the smallest unit of the currency. */
export const PACK = { credits: 10, amount: 1000, currency: "brl" };
/** Days a buyer has to ask for their money back, not counting the day of the payment (Brazilian consumer code, art. 49). */
export const REFUND_DAYS = 7;
/** After a refund, days until that person can buy again: the money comes back in full even for credits already spent. */
export const PAUSE_DAYS = 30;
