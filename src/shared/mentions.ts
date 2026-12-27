const MENTION_RE = /@([^\s@]{1,40})/g;

export type MentionToken =
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "mention"; readonly value: string };

/** Split body/comment text into plain runs and @mentions. */
export function tokenizeMentions(text: string): MentionToken[] {
  const out: MentionToken[] = [];
  MENTION_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = MENTION_RE.exec(text))) {
    if (m.index > last) {
      out.push({ kind: "text", value: text.slice(last, m.index) });
    }
    out.push({ kind: "mention", value: m[1] || "" });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", value: text.slice(last) });
  return out;
}

export function mentionQueryAtCaret(text: string, caret: number): string | null {
  const left = text.slice(0, caret);
  const at = left.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(left[at - 1] || "")) return null;
  const q = left.slice(at + 1);
  if (q.includes(" ") || q.includes("\n")) return null;
  return q;
}
