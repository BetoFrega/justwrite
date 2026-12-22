/** A stretch of a text. marks: the 1-based numbers of the quotes over it. ends: those that end with it. */
export type Passage = { text: string; marks: number[]; ends: number[] };

/** Cuts a text at the quotes found in it. An empty quote, or one that is not in the text, marks nothing. */
export function markPassages(text: string, quotes: string[]): Passage[] {
  const found = quotes
    .map((quote, i) => ({ number: i + 1, from: quote ? text.indexOf(quote) : -1, length: quote.length }))
    .filter((q) => q.from >= 0)
    .map((q) => ({ ...q, to: q.from + q.length }));
  const cuts = [...new Set([0, text.length, ...found.flatMap((q) => [q.from, q.to])])].sort((a, b) => a - b);
  return cuts.slice(1).map((to, i) => ({
    text: text.slice(cuts[i], to),
    marks: found.filter((q) => q.from <= cuts[i] && q.to >= to).map((q) => q.number),
    ends: found.filter((q) => q.to === to).map((q) => q.number),
  }));
}
