import { markdownText } from "@shared/officeStructuredCommands";
import type { StructuredPreparation } from "../editors/structuredEditing";

export const MARKDOWN_MAX_BYTES = 1024 * 1024;
type SourceBinding = { read(): string; write(text: string): void; eolBytes(): number; bomBytes(): number };

// A terminal newline terminates the previous line; the empty document has one blank line.
function lines(text: string, start: number, limit: number) {
  let count = 1, from = 0;
  for (; count < start; count++) {
    const end = text.indexOf("\n", from);
    if (end < 0 || end + 1 >= text.length) return { rows: [], next: null };
    from = end + 1;
  }
  const rows: { line: number; from: number; to: number }[] = [];
  let more = false;
  for (let i = 0; i < limit; i++) {
    const end = text.indexOf("\n", from);
    rows.push({ line: count++, from, to: end < 0 ? text.length : end });
    more = end >= 0 && end + 1 < text.length;
    if (!more) break;
    from = end + 1;
  }
  return { rows, next: more ? count : null };
}

export const prepareMarkdown: StructuredPreparation<SourceBinding> = (source, cmd) => {
  const before = source.read();
  if (cmd.op === "source.read") {
    const { rows, next } = lines(before, cmd.start ?? 1, cmd.limit ?? 6);
    const data = { lines: rows.map(({ line, from, to }) => {
      const text = to - from <= 4000 ? before.slice(from, to) : null;
      return { line, text: markdownText.safeParse(text).success ? text : null };
    }), next };
    return { label: "마크다운 원문 읽기", reads: true, preview: data, apply: () => data };
  }
  if (cmd.op !== "source.replace" && cmd.op !== "source.insert") throw Error("지원하지 않는 마크다운 명령");
  if (cmd.op === "source.insert" && !cmd.text.length) throw Error("삽입할 텍스트가 없습니다.");
  const row = lines(before, cmd.line, 1).rows[0];
  if (!row || row.to - row.from !== cmd.expected.length || before.slice(row.from, row.to) !== cmd.expected) {
    throw Error("현재 줄과 요청이 다릅니다.");
  }
  let after: string;
  if (cmd.op === "source.replace") after = before.slice(0, row.from) + cmd.text + before.slice(row.to);
  else after = before.slice(0, row.to) + "\n" + cmd.text + before.slice(row.to);
  const eolExtra = source.eolBytes() - 1;
  // No implicit encoding/truncation or save. Check the size the user would actually download.
  const bytes = new TextEncoder().encode(after).byteLength + source.bomBytes() +
    (eolExtra ? (after.match(/\n/g)?.length ?? 0) : 0);
  if (bytes > MARKDOWN_MAX_BYTES) throw Error("마크다운 편집 사본은 최대 1MiB입니다.");
  return {
    label: cmd.op === "source.replace" ? "마크다운 한 줄 바꾸기" : "마크다운 다음 줄에 삽입",
    reads: false,
    preview: { "기준 줄": cmd.line, "기존 내용": cmd.expected, "입력 내용": cmd.text },
    apply() {
      if (source.read() !== before) throw Error("마크다운 원문이 바뀌었습니다.");
      if (before !== after) source.write(after);
      return { changed: before !== after };
    },
  };
};
