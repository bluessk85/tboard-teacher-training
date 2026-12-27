import type { Attachment, BoardSnapshot, Comment, Post, Section } from "@shared/types";
import { LINK_PREVIEW_TYPE } from "@shared/attachments";
import { POLL_ATTACHMENT_TYPE } from "@shared/types";

export function absoluteUrl(origin: string, url?: string): string {
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/")) return `${origin.replace(/\/$/, "")}${url}`;
  return url;
}

export function formatAttachment(origin: string, a: Attachment, index: number): string {
  const lines: string[] = [];
  if (a.type === LINK_PREVIEW_TYPE || a.preview) {
    const p = a.preview;
    const url = absoluteUrl(origin, a.url || p?.url);
    lines.push(`- [link ${index}] ${p?.title || a.name || url}`);
    if (url) lines.push(`  - url: ${url}`);
    if (p?.siteName) lines.push(`  - site: ${p.siteName}`);
    if (p?.description) lines.push(`  - description: ${p.description}`);
    if (p?.image) lines.push(`  - image: ${absoluteUrl(origin, p.image)}`);
    return lines.join("\n");
  }
  if (a.type === POLL_ATTACHMENT_TYPE || a.poll) {
    const mode = a.poll?.mode || "single";
    const opts = (a.poll?.options || []).map((o) => o.label).join(" | ");
    lines.push(`- [poll ${index}] mode=${mode}; options: ${opts || "(none)"}`);
    return lines.join("\n");
  }
  const url = absoluteUrl(origin, a.url);
  const kind = a.type.startsWith("image/")
    ? "image"
    : a.type.startsWith("text/") || a.type === "application/json"
      ? "text-file"
      : a.type === "application/pdf"
        ? "pdf"
        : "file";
  lines.push(`- [${kind} ${index}] ${a.name || a.key} (${a.type}, ${a.size} bytes)`);
  if (url) lines.push(`  - url: ${url}`);
  lines.push(`  - key: ${a.key}`);
  return lines.join("\n");
}

function formatComments(comments: Comment[] | undefined): string {
  if (!comments?.length) return "";
  const lines = comments.map(
    (c) => `  - ${c.authorName || "익명"}: ${c.body.replace(/\n/g, " ")}`,
  );
  return `Comments:\n${lines.join("\n")}\n`;
}

export function formatPost(
  origin: string,
  post: Post,
  opts?: { sectionTitle?: string; includeComments?: boolean },
): string {
  const parts: string[] = [];
  parts.push(`### ${post.title || "(제목 없음)"}`);
  parts.push(`- id: ${post.id}`);
  parts.push(`- author: ${post.authorName || "익명"}`);
  parts.push(`- status: ${post.status}`);
  parts.push(`- updated: ${post.updatedAt}`);
  if (opts?.sectionTitle) parts.push(`- section: ${opts.sectionTitle}`);
  if (post.position.lat != null && post.position.lng != null) {
    parts.push(`- map: ${post.position.lat}, ${post.position.lng}`);
  }
  if (post.body?.trim()) {
    parts.push("");
    parts.push(post.body.trim());
  }
  if (post.attachments?.length) {
    parts.push("");
    parts.push("Attachments:");
    post.attachments.forEach((a, i) => parts.push(formatAttachment(origin, a, i)));
  }
  if (opts?.includeComments !== false) {
    const c = formatComments(post.comments);
    if (c) {
      parts.push("");
      parts.push(c.trimEnd());
    }
  }
  return parts.join("\n");
}

export function formatBoardMarkdown(origin: string, snap: BoardSnapshot): string {
  const { board, sections, posts } = snap;
  const bySection = new Map<string | null, Post[]>();
  for (const p of posts) {
    const key = p.sectionId;
    const list = bySection.get(key) || [];
    list.push(p);
    bySection.set(key, list);
  }

  const orderedSections: { id: string | null; title: string }[] = [
    ...sections
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ id: s.id, title: s.title })),
  ];
  if (bySection.has(null) || sections.length === 0) {
    orderedSections.push({ id: null, title: sections.length ? "미분류" : "Posts" });
  }

  const lines: string[] = [];
  lines.push(`# ${board.title}`);
  lines.push(`- slug: ${board.slug}`);
  lines.push(`- id: ${board.id}`);
  lines.push(`- format: ${board.format}`);
  lines.push(`- visibility: ${board.visibility}`);
  lines.push(`- updated: ${board.updatedAt}`);
  if (board.description?.trim()) {
    lines.push("");
    lines.push(board.description.trim());
  }
  lines.push("");
  lines.push(`Posts: ${posts.length} · Sections: ${sections.length}`);

  const seen = new Set<string>();
  for (const sec of orderedSections) {
    const list = (bySection.get(sec.id) || []).filter((p) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    if (!list.length && sec.id === null && sections.length > 0) continue;
    lines.push("");
    lines.push(`## ${sec.title}`);
    if (!list.length) {
      lines.push("_(empty)_");
      continue;
    }
    for (const post of list) {
      lines.push("");
      lines.push(formatPost(origin, post, { sectionTitle: sec.title }));
    }
  }

  // orphans not covered (dangling section ids)
  const leftovers = posts.filter((p) => !seen.has(p.id));
  if (leftovers.length) {
    lines.push("");
    lines.push("## Other");
    for (const post of leftovers) {
      lines.push("");
      lines.push(formatPost(origin, post));
    }
  }

  return lines.join("\n");
}

export function sectionTitleFor(
  sections: Section[],
  sectionId: string | null,
): string | undefined {
  if (!sectionId) return undefined;
  return sections.find((s) => s.id === sectionId)?.title;
}

export function isImageAttachment(a: Attachment): boolean {
  return a.type.startsWith("image/");
}

export function isTextishAttachment(a: Attachment): boolean {
  return (
    a.type.startsWith("text/") ||
    a.type === "application/json" ||
    a.type === "application/xml" ||
    /\.(txt|md|csv|json|xml|html?)$/i.test(a.name || "")
  );
}
