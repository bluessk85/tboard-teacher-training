/**
 * Pure board export builders (CSV + JSON). No DOM, no fetch.
 * Client download helper lives in `src/client/lib/exportBoard.ts` (UTF-8 BOM for CSV).
 * Keep column list / escape behavior in sync with `scripts/check-export-board.mjs`.
 */

import type {
  Attachment,
  Board,
  BoardPage,
  BoardSnapshot,
  CanvasObject,
  Connection,
  Post,
  Section,
} from "./types";

/** Fixed CSV columns (custom field columns are appended as `field:<id>`). */
export const POST_CSV_BASE_COLUMNS = [
  "id",
  "title",
  "body",
  "authorName",
  "sectionId",
  "status",
  "color",
  "createdAt",
  "updatedAt",
  "attachmentCount",
  "commentCount",
  "reactionTotal",
] as const;

export type PostCsvBaseColumn = (typeof POST_CSV_BASE_COLUMNS)[number];

/** Post shape for export; includes optional `fields` (custom field values by def id). */
export type ExportablePost = Post & {
  fields?: Record<string, unknown> | null;
};

/**
 * RFC 4180-style CSV field escape.
 * Quotes when value contains comma, quote, CR, or LF; doubles internal quotes.
 * null/undefined → empty string (unquoted).
 */
export function csvEscape(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function reactionTotal(post: ExportablePost): number {
  return (post.reactions ?? []).reduce((sum, r) => sum + (r.count ?? 0), 0);
}

/**
 * Prefer board def order; fall back to keys seen on posts (orphans last, sorted).
 */
function collectFieldIds(
  posts: readonly ExportablePost[],
  defIds?: readonly string[],
): string[] {
  if (defIds?.length) {
    const ordered = [...defIds];
    const known = new Set(ordered);
    const orphan = new Set<string>();
    for (const post of posts) {
      const fields = post.fields;
      if (!fields || typeof fields !== "object") continue;
      for (const key of Object.keys(fields)) {
        if (!known.has(key)) orphan.add(key);
      }
    }
    return [...ordered, ...[...orphan].sort()];
  }
  const ids = new Set<string>();
  for (const post of posts) {
    const fields = post.fields;
    if (!fields || typeof fields !== "object") continue;
    for (const key of Object.keys(fields)) {
      ids.add(key);
    }
  }
  return [...ids].sort();
}

function fieldCell(post: ExportablePost, fieldId: string): string {
  const fields = post.fields;
  if (!fields || typeof fields !== "object") return "";
  const v = fields[fieldId];
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/**
 * Flat posts CSV (no UTF-8 BOM — download helper adds BOM for Excel).
 * Empty posts → header-only (single header line + trailing newline).
 * Dynamic columns: `field:<id>` for every key seen in any post.fields, sorted.
 */
export function postsToCsv(
  posts: readonly ExportablePost[],
  opts?: { fieldDefIds?: readonly string[] },
): string {
  const fieldIds = collectFieldIds(posts, opts?.fieldDefIds);
  const headers = [
    ...POST_CSV_BASE_COLUMNS,
    ...fieldIds.map((id) => `field:${id}`),
  ];
  const lines: string[] = [headers.map((h) => csvEscape(h)).join(",")];

  for (const post of posts) {
    const row: Array<string | number> = [
      post.id ?? "",
      post.title ?? "",
      post.body ?? "",
      post.authorName ?? "",
      post.sectionId ?? "",
      post.status ?? "",
      post.color ?? "",
      post.createdAt ?? "",
      post.updatedAt ?? "",
      post.attachments?.length ?? 0,
      post.comments?.length ?? 0,
      reactionTotal(post),
    ];
    for (const fid of fieldIds) {
      row.push(fieldCell(post, fid));
    }
    lines.push(row.map((c) => csvEscape(c)).join(","));
  }

  return `${lines.join("\n")}\n`;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Excel 2003 XML. Same columns as postsToCsv. Excel opens it without a zip library. */
export function postsToExcelXml(
  posts: readonly ExportablePost[],
  opts?: { fieldDefIds?: readonly string[] },
): string {
  const fieldIds = collectFieldIds(posts, opts?.fieldDefIds);
  const headers = [...POST_CSV_BASE_COLUMNS, ...fieldIds.map((id) => `field:${id}`)];
  const cell = (value: string | number) => {
    const text = String(value);
    const numeric = typeof value === "number" && Number.isFinite(value);
    return `<Cell><Data ss:Type="${numeric ? "Number" : "String"}">${xmlEscape(text)}</Data></Cell>`;
  };
  const rows = [
    `<Row>${headers.map((h) => cell(h)).join("")}</Row>`,
    ...posts.map((post) => {
      const values: Array<string | number> = [
        post.id ?? "",
        post.title ?? "",
        post.body ?? "",
        post.authorName ?? "",
        post.sectionId ?? "",
        post.status ?? "",
        post.color ?? "",
        post.createdAt ?? "",
        post.updatedAt ?? "",
        post.attachments?.length ?? 0,
        post.comments?.length ?? 0,
        reactionTotal(post),
        ...fieldIds.map((fid) => fieldCell(post, fid)),
      ];
      return `<Row>${values.map((v) => cell(v)).join("")}</Row>`;
    }),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Worksheet ss:Name="Posts"><Table>
${rows.join("\n")}
</Table></Worksheet></Workbook>
`;
}

/** One row per display name. Drafts stay out. */
export function authorsToCsv(
  posts: readonly Pick<ExportablePost, "authorName" | "status" | "comments">[],
): string {
  const tally = new Map<string, { posts: number; comments: number }>();
  for (const post of posts) {
    if (post.status === "draft") continue;
    const name = post.authorName.trim() || "이름 없음";
    const row = tally.get(name) ?? { posts: 0, comments: 0 };
    row.posts += 1;
    row.comments += post.comments?.length ?? 0;
    tally.set(name, row);
  }
  const lines = ["authorName,postCount,commentCount"];
  for (const [name, row] of tally) {
    lines.push([csvEscape(name), row.posts, row.comments].join(","));
  }
  return `${lines.join("\n")}\n`;
}

/** Published posts only. */
export function boardToRss(opts: {
  title: string;
  link: string;
  posts: readonly Pick<Post, "id" | "title" | "body" | "authorName" | "createdAt" | "status">[];
}): string {
  const items = opts.posts
    .filter((p) => p.status === "published")
    .map((post) => {
      const title = post.title.trim() || "제목 없음";
      const when = post.createdAt ? new Date(post.createdAt).toUTCString() : "";
      return `<item><title>${xmlEscape(title)}</title><link>${xmlEscape(opts.link)}</link><guid isPermaLink="false">${xmlEscape(post.id)}</guid><pubDate>${xmlEscape(when)}</pubDate><author>${xmlEscape(post.authorName.trim())}</author><description>${xmlEscape(post.body)}</description></item>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>${xmlEscape(opts.title.trim() || "보드")}</title><link>${xmlEscape(opts.link)}</link><description>${xmlEscape(opts.title)}</description>
${items.join("\n")}
</channel></rss>
`;
}

/** Attachment metadata only — never media bytes. */
function exportAttachment(att: Attachment): Attachment {
  return {
    key: att.key,
    name: att.name,
    type: att.type,
    size: att.size,
    ...(att.url !== undefined ? { url: att.url } : {}),
    ...(att.preview !== undefined ? { preview: att.preview } : {}),
    ...(att.poll !== undefined ? { poll: att.poll } : {}),
  };
}

function exportPost(post: ExportablePost): Omit<ExportablePost, "authorKey"> {
  const { authorKey: _omit, ...rest } = post;
  void _omit;
  return {
    ...rest,
    attachments: (post.attachments ?? []).map(exportAttachment),
    ...(post.fields != null ? { fields: post.fields } : {}),
  };
}

export interface ExportBoardSubset {
  id: string;
  slug: string;
  title: string;
  description: string;
  format: Board["format"];
  settings: Board["settings"];
  wallpaper: string;
}

export interface BoardExportJson {
  version: 1;
  exportedAt: string;
  board: ExportBoardSubset;
  sections: Section[];
  posts: Array<Omit<ExportablePost, "authorKey">>;
  connections: Connection[];
  pages: BoardPage[];
  canvasObjects: CanvasObject[];
}

/**
 * Snapshot → JSON export (version 1).
 * Omits authorKey on every post; includes board settings (customFields when present);
 * attachment metadata only (no media bytes).
 */
/** One post heading plus body and attachment names. Drafts stay out. */
export function boardToMarkdown(opts: {
  title: string;
  sections: readonly { id: string; title: string; position: number }[];
  posts: readonly Pick<
    Post,
    "title" | "body" | "authorName" | "sectionId" | "status" | "attachments"
  >[];
}): string {
  const sections = [...opts.sections].sort((a, b) => a.position - b.position);
  const posts = opts.posts.filter((p) => p.status !== "draft");
  const lines = [`# ${opts.title.trim() || "보드"}`, ""];
  const write = (heading: string | null, group: typeof posts) => {
    if (heading) lines.push(`## ${heading}`, "");
    for (const post of group) {
      lines.push(`### ${post.title.trim() || "제목 없음"}`);
      if (post.authorName.trim()) lines.push(post.authorName.trim());
      if (post.body.trim()) lines.push("", post.body.replace(/\r\n/g, "\n").trim());
      for (const att of post.attachments ?? []) {
        if (att.name) lines.push(`- ${att.name}`);
      }
      lines.push("");
    }
  };
  if (sections.length === 0) {
    write(null, posts);
  } else {
    const sectionIds = new Set(sections.map((s) => s.id));
    for (const section of sections) {
      write(
        section.title,
        posts.filter((p) => p.sectionId === section.id),
      );
    }
    const loose = posts.filter((p) => !p.sectionId || !sectionIds.has(p.sectionId));
    if (loose.length) write(null, loose);
  }
  return `${lines.join("\n").trim()}\n`;
}

export function snapshotToExportJson(
  snapshot: Pick<
    BoardSnapshot,
    "board" | "sections" | "posts" | "connections" | "pages" | "canvasObjects"
  >,
  exportedAt: string = new Date().toISOString(),
): BoardExportJson {
  const b = snapshot.board;
  return {
    version: 1,
    exportedAt,
    board: {
      id: b.id,
      slug: b.slug,
      title: b.title,
      description: b.description,
      format: b.format,
      settings: b.settings ?? {},
      wallpaper: b.wallpaper,
    },
    sections: snapshot.sections ?? [],
    posts: (snapshot.posts ?? []).map((p) => exportPost(p as ExportablePost)),
    connections: snapshot.connections ?? [],
    pages: snapshot.pages ?? [],
    canvasObjects: snapshot.canvasObjects ?? [],
  };
}
