export type DocSuggest = { kind: "at" | "wiki"; query: string; take: number };

/** `@페이지` or `[[페이지` at the caret. `take` is how many characters to delete. */
export function matchDocSuggest(textBefore: string): DocSuggest | null {
  const wiki = /\[\[([^\]\n]*)$/.exec(textBefore);
  if (wiki) return { kind: "wiki", query: wiki[1] ?? "", take: wiki[0].length };
  const at = /@([^\s@[\]]*)$/.exec(textBefore);
  if (!at || at.index === undefined) return null;
  if (at.index > 0 && !/\s/.test(textBefore[at.index - 1] ?? "")) return null;
  return { kind: "at", query: at[1] ?? "", take: at[0].length };
}

export const DOC_DATE_MENTIONS = [
  { id: "today", title: "오늘" },
  { id: "tomorrow", title: "내일" },
  { id: "yesterday", title: "어제" },
] as const;
