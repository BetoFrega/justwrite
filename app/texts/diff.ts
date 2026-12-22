export type Change = { kind: "same" | "added" | "removed"; text: string };

/** Past this many cells (two texts of about 2,000 words with nothing in common), whole lines are compared. */
const MAX_CELLS = 16_000_000;

const words = (text: string) => text.split(/(\s+)/).filter(Boolean);
const lines = (text: string) => text.split(/(\n+)/).filter(Boolean);

/**
 * What changed from one text to the next, in reading order: words kept, removed and added. The kept
 * and removed pieces join back into `before`; the kept and added ones, into `after`.
 */
export function diffTexts(before: string, after: string): Change[] {
  const [a, b] = [words(before), words(after)];
  return a.length * b.length > MAX_CELLS ? diffTokens(lines(before), lines(after)) : diffTokens(a, b);
}

function diffTokens(a: string[], b: string[]): Change[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const kept = (text: string): Change => ({ kind: "same", text });
  return merged([
    kept(a.slice(0, start).join("")),
    ...commonSubsequence(a.slice(start, a.length - end), b.slice(start, b.length - end)),
    kept(a.slice(a.length - end).join("")),
  ]);
}

function commonSubsequence(a: string[], b: string[]): Change[] {
  // longest[i][j]: tokens in common between a from i on and b from j on.
  const width = b.length + 1;
  const longest = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      longest[i * width + j] =
        a[i] === b[j]
          ? longest[(i + 1) * width + j + 1] + 1
          : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
    }
  }
  const changes: Change[] = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      changes.push({ kind: "same", text: a[i++] });
      j++;
    } else if (j === b.length || (i < a.length && longest[(i + 1) * width + j] >= longest[i * width + j + 1])) {
      changes.push({ kind: "removed", text: a[i++] });
    } else {
      changes.push({ kind: "added", text: b[j++] });
    }
  }
  return changes;
}

/** Joins neighbours into phrases, what was removed before what took its place. A lone space between two changes joins them. */
function merged(changes: Change[]): Change[] {
  const result: Change[] = [];
  let [removed, added] = ["", ""];
  const flush = () => {
    if (removed) result.push({ kind: "removed", text: removed });
    if (added) result.push({ kind: "added", text: added });
    [removed, added] = ["", ""];
  };
  changes.forEach(({ kind, text }, i) => {
    if (!text) return;
    const next = changes[i + 1];
    const joins = /^[^\S\n]+$/.test(text) && (removed || added) && next && next.kind !== "same";
    if (kind === "same" && !joins) {
      flush();
      const last = result.at(-1);
      if (last?.kind === "same") last.text += text;
      else result.push({ kind, text });
      return;
    }
    if (kind !== "added") removed += text;
    if (kind !== "removed") added += text;
  });
  flush();
  return result;
}
