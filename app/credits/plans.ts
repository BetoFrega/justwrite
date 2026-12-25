/** The monthly plans, lowest first: the roasts each brings a day beyond the free one, and its price in centavos. */
export const PLANS = {
  reescrita: { daily: 1, amount: 1000 },
  oficina: { daily: 3, amount: 2000 },
  maratona: { daily: 6, amount: 4000 },
};
export type Plan = keyof typeof PLANS;
