import { boardPostsToCsv } from "@shared/boardExport";
import type { Post, Section } from "@shared/types";

export function downloadBoardCsv(
  boardTitle: string,
  posts: readonly Post[],
  sections: readonly Section[],
  opts?: { includeAuthor?: boolean },
) {
  const safe = (boardTitle || "board").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 40);
  // BOM helps Excel open Korean CSV
  const text = `\ufeff${boardPostsToCsv(posts, sections, opts)}`;
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safe}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
