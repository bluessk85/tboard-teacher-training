export const PRINT_BODY_CHOICES = [
  { mode: "title", label: "제목만", description: "글 제목만 빠르게 훑어볼 때" },
  { mode: "summary", label: "제목 + 본문 요약", description: "본문 첫 3줄, 최대 160자까지만 인쇄합니다." },
  { mode: "full", label: "제목 + 본문 전체", description: "‘더 보기’ 아래 내용까지 원래 줄바꿈대로 인쇄합니다." },
] as const;

export type PrintBodyMode = (typeof PRINT_BODY_CHOICES)[number]["mode"];

export function getPrintBody(body: string, mode: PrintBodyMode): string {
  if (mode === "title") return "";
  const text = body.trim();
  if (mode === "full") return text;

  const lines = text.split(/\r\n?|\n/).map((line) => line.trim()).filter(Boolean);
  const excerpt = Array.from(lines.slice(0, 3).join("\n"));
  return excerpt.slice(0, 160).join("").trimEnd() + (lines.length > 3 || excerpt.length > 160 ? "…" : "");
}

export function selectPrintGroups<T extends { id: string; posts: readonly unknown[] }>(
  groups: readonly T[],
  collapsed: ReadonlySet<string>,
  includeFolded: boolean,
): T[] {
  return groups.filter((group) => group.posts.length > 0 && (includeFolded || !collapsed.has(group.id)));
}

export type PrintLine = { kind: "section" | "title" | "body" | "meta"; text: string; postId?: string };
export type PrintGroup = { title: string; entries: PrintLine[][] };
export function paginatePrintLines(
  lines: readonly PrintLine[],
  columns: 1 | 2,
  capacity: number,
  measure: (line: PrintLine) => number,
  boxSpace = 0,
): PrintLine[][][] {
  const filled: PrintLine[][] = [];
  let column: PrintLine[] = [];
  let height = 0;
  const nextColumn = () => {
    if (column.length) filled.push(column);
    column = [];
    height = 0;
  };
  const withBox = (line: PrintLine, size: number, previous?: PrintLine) =>
    size + (line.postId && line.postId !== previous?.postId ? boxSpace : 0);
  const add = (line: PrintLine, size: number) => {
    height += withBox(line, size, column.at(-1));
    column.push(line);
  };
  const sizes = lines.map(measure);
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const isHeading = (line: PrintLine) => line.kind === "title" || line.kind === "section";
  const startSize = (line: PrintLine, i: number) => {
    if (isHeading(line) || !line.text) return sizes[i]!;
    const first = segmenter.segment(line.text).containing(0);
    return measure({ ...line, text: first?.segment ?? line.text });
  };
  lines.forEach((line, i) => {
    const size = sizes[i]!;
    const next = lines[i + 1];
    if (next && isHeading(line)) {
      const third = line.kind === "section" && next.kind === "title" ? lines[i + 2] : undefined;
      const following = withBox(next, startSize(next, i + 1), line)
        + (third ? withBox(third, startSize(third, i + 2), next) : 0);
      if (height + withBox(line, size, column.at(-1)) + following > capacity
        && withBox(line, size) + following <= capacity) nextColumn();
    }
    if (isHeading(line) && height + withBox(line, size, column.at(-1)) > capacity
      && withBox(line, size) <= capacity) nextColumn();
    if (height + withBox(line, size, column.at(-1)) <= capacity) {
      add(line, size);
      return;
    }

    if (!line.text) {
      nextColumn();
      add(line, size);
      return;
    }

    // A single logical line can wrap across several columns, for example a long URL.
    const parts = [...segmenter.segment(line.text)]
      .map(({ segment }) => segment);
    for (let start = 0; start < parts.length;) {
      let low = start;
      let high = parts.length;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        const fragment = { ...line, text: parts.slice(start, mid).join("") };
        if (height + withBox(fragment, measure(fragment), column.at(-1)) <= capacity) low = mid;
        else high = mid - 1;
      }
      if (low === start && column.length) {
        nextColumn();
        continue;
      }
      // The capacity of a normal page easily fits any single grapheme.
      const end = Math.max(start + 1, low);
      const fragment = { ...line, text: parts.slice(start, end).join("") };
      add(fragment, measure(fragment));
      start = end;
      if (start < parts.length) nextColumn();
    }
  });
  nextColumn();
  return filled.flatMap((_, i) => i % columns === 0 ? [filled.slice(i, i + columns)] : []);
}
