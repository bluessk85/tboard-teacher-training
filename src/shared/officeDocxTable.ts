/** Bounded text-only table input shared by command validation and DOCX save. */
export function parseDocxTableRows(input: unknown): string[][] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 8) {
    throw Error("새 표는 1~8줄이어야 합니다.");
  }
  if (!Array.isArray(input[0]) || input[0].length < 1 || input[0].length > 6) {
    throw Error("새 표는 1~6칸이어야 합니다.");
  }
  const columns = input[0].length;
  return Array.from(input, (row: unknown) => {
    if (!Array.isArray(row) || row.length !== columns) {
      throw Error("표의 모든 줄은 칸 수가 같아야 합니다.");
    }
    return Array.from(row, (cell: unknown) => {
      if (typeof cell !== "string" || cell.length > 160 || /[^\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(cell)) {
        throw Error("표 칸에는 줄바꿈이나 탭 없이 160자까지 넣을 수 있습니다.");
      }
      return cell;
    });
  });
}
