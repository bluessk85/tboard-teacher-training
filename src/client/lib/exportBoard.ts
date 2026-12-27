/**
 * Client board export: browser download + thin wrappers around @shared builders.
 */

import type { BoardSnapshot } from "@shared/types";
import { sortCustomFieldDefs } from "@shared/customFields";
import { authorsToCsv, postsToCsv, postsToExcelXml, snapshotToExportJson } from "@shared/exportBoard";
import { storedZip } from "@shared/storedZip";
import { mediaSrc } from "./media";

export { authorsToCsv, postsToCsv, postsToExcelXml, snapshotToExportJson } from "@shared/exportBoard";

const UTF8_BOM = "\uFEFF";

const PRINT_FORMATS = [
  "wall",
  "columns",
  "grid",
  "stream",
  "rows",
  "timeline",
  "table",
] as const;

export function isPrintSupportedFormat(format: string): boolean {
  return (PRINT_FORMATS as readonly string[]).includes(format);
}

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Trigger a text file download. CSV gets a UTF-8 BOM for Excel. */
export function downloadTextFile(filename: string, text: string, mime: string): void {
  const isCsv = filename.toLowerCase().endsWith(".csv") || /csv/i.test(mime);
  const body = isCsv && !text.startsWith(UTF8_BOM) ? `${UTF8_BOM}${text}` : text;
  downloadBlob(filename, new Blob([body], { type: mime || "text/plain;charset=utf-8" }));
}

function exportDateStamp(d = new Date()): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

/** Owner-only CSV download (callers must gate isOwner). */
export function downloadBoardCsv(snapshot: BoardSnapshot): void {
  const fieldDefIds = sortCustomFieldDefs(snapshot.board.settings.customFields).map((d) => d.id);
  const ymd = exportDateStamp();
  downloadTextFile(
    `tboard-${snapshot.board.slug}-${ymd}.csv`,
    postsToCsv(snapshot.posts, { fieldDefIds }),
    "text/csv;charset=utf-8",
  );
}

function stampName(slug: string, ext: string): string {
  return `tboard-${slug}-${exportDateStamp()}.${ext}`;
}

export function downloadPostsExcel(
  slug: string,
  posts: BoardSnapshot["posts"],
  fieldDefIds?: string[],
): void {
  downloadTextFile(
    stampName(slug, "xls"),
    postsToExcelXml(posts, { fieldDefIds }),
    "application/vnd.ms-excel",
  );
}

export function downloadAuthorsCsv(slug: string, posts: BoardSnapshot["posts"]): void {
  downloadTextFile(stampName(slug, "authors.csv"), authorsToCsv(posts), "text/csv;charset=utf-8");
}

function wrapCanvas(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text.replace(/\s+/g, " ").trim()) {
    const next = line + ch;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = ch.trim() ? ch : "";
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

/** Text cards as one PNG. ponytail: first 24 published posts, no photos. */
export function downloadBoardPng(title: string, slug: string, posts: BoardSnapshot["posts"]): void {
  const shown = posts.filter((p) => p.status !== "draft").slice(0, 24);
  const width = 880;
  const cardW = 400;
  const gap = 16;
  const cards = shown.map((post) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return { h: 80, lines: [post.title || "제목 없음"] };
    ctx.font = "15px sans-serif";
    const body = wrapCanvas(ctx, `${post.authorName}  ${post.body || ""}`, cardW - 28);
    const lines = [post.title.trim() || "제목 없음", ...body];
    return { h: 36 + lines.length * 22, lines };
  });
  const colH = [gap, gap];
  const placed = cards.map((card, i) => {
    const col = i % 2;
    const y = colH[col];
    colH[col] += card.h + gap;
    return { ...card, x: gap + col * (cardW + gap), y };
  });
  const height = Math.max(120, ...colH) + 48;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#f3eee4";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#1c1917";
  ctx.font = "700 22px sans-serif";
  ctx.fillText(title || "보드", gap, 36);
  for (const card of placed) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(card.x, card.y + 28, cardW, card.h);
    ctx.fillStyle = "#1c1917";
    card.lines.forEach((line, li) => {
      ctx.font = li === 0 ? "700 16px sans-serif" : "15px sans-serif";
      ctx.fillText(line, card.x + 14, card.y + 52 + li * 22);
    });
  }
  canvas.toBlob((blob) => {
    if (!blob) return;
    downloadBlob(stampName(slug, "png"), blob);
  }, "image/png");
}

/** Stored zip of same-origin files. ponytail: 30 files / 15MB, skip failures. */
export async function downloadAttachmentZip(slug: string, posts: BoardSnapshot["posts"]): Promise<void> {
  const files: { name: string; data: Uint8Array }[] = [];
  let bytes = 0;
  const seen = new Set<string>();
  for (const post of posts) {
    if (files.length >= 30 || bytes >= 15_000_000) break;
    for (const att of post.attachments ?? []) {
      if (files.length >= 30 || bytes >= 15_000_000) break;
      if (!att.key || att.type === "application/x-link-preview" || att.type === "application/x-poll") continue;
      const src = mediaSrc(att, true);
      if (/^https?:\/\//i.test(src) && !src.startsWith(location.origin)) continue;
      try {
        const res = await fetch(src, { credentials: "include" });
        if (!res.ok) continue;
        const data = new Uint8Array(await res.arrayBuffer());
        if (bytes + data.length > 15_000_000) continue;
        let name = (att.name || att.key).replace(/[\\/]/g, "_").slice(0, 80);
        if (seen.has(name)) name = `${files.length}-${name}`;
        seen.add(name);
        files.push({ name, data });
        bytes += data.length;
      } catch {
        /* skip one file */
      }
    }
  }
  if (!files.length) throw new Error("받을 파일이 없습니다");
  const zip = storedZip(files);
  const zipBytes = zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
  downloadBlob(stampName(slug, "zip"), new Blob([zipBytes], { type: "application/zip" }));
}

/** Owner-only JSON download. */
export function downloadBoardJson(snapshot: BoardSnapshot): void {
  const ymd = exportDateStamp();
  downloadTextFile(
    `tboard-${snapshot.board.slug}-${ymd}.json`,
    JSON.stringify(snapshotToExportJson(snapshot), null, 2),
    "application/json;charset=utf-8",
  );
}
