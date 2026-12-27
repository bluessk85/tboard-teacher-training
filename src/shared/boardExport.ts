import type { Post, Section } from "./types";

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** UTF-8 CSV of board posts for Sheets / Excel / 한글. Pure — no DOM. */
export function boardPostsToCsv(
  posts: readonly Post[],
  sections: readonly Section[],
  opts?: { includeAuthor?: boolean },
): string {
  const includeAuthor = opts?.includeAuthor !== false;
  const titleOf = (sectionId: string | null | undefined) =>
    sectionId ? sections.find((s) => s.id === sectionId)?.title || "" : "";
  const header = includeAuthor
    ? ["title", "body", "author", "section", "createdAt", "id"]
    : ["title", "body", "section", "createdAt", "id"];
  const lines = [header.join(",")];
  const sorted = [...posts].sort(
    (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)),
  );
  for (const post of sorted) {
    const cols = [
      csvEscape(post.title || ""),
      csvEscape(post.body || ""),
      ...(includeAuthor ? [csvEscape(post.authorName || "")] : []),
      csvEscape(titleOf(post.sectionId)),
      csvEscape(post.createdAt || ""),
      csvEscape(post.id),
    ];
    lines.push(cols.join(","));
  }
  return lines.join("\n");
}
