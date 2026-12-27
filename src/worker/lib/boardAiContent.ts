import type { Comment, Post } from "@shared/types";
import { getMedia, MediaReadLimitError } from "./mediaStore";

// Keep request size and usage bounded, but never quietly truncate a board.
export const MAX_BOARD_INPUT_BYTES = 128 * 1024;
const encoder = new TextEncoder();
const utf8 = new TextDecoder("utf-8", { fatal: true });
const textTypes = new Set(["text/plain", "text/markdown", "text/x-markdown", "text/csv", "text/tab-separated-values"]);
const textExtension = /\.(txt|md|markdown|csv|tsv)$/i;

export class AiBoardInputTooLarge extends Error {}

function isTextFile(type: string, name: string): boolean {
  const mime = type.split(";")[0].trim().toLowerCase();
  return textTypes.has(mime) || ((!mime || mime === "application/octet-stream") && textExtension.test(name));
}

export async function loadBoardAiContent(
  env: Pick<Env, "MEDIA" | "MEDIA_KV">,
  ctx: { boardTitle: string; boardDescription: string; posts: Post[]; comments?: Comment[]; prompt: string },
) {
  const posts = ctx.posts.map((p) => ({ postId: p.id, title: p.title, body: p.body, comments: [] as string[], attachments: [] as string[] }));
  const byId = new Map(posts.map((p) => [p.postId, p]));
  let commentCount = 0;
  for (const comment of ctx.comments ?? []) {
    const post = byId.get(comment.postId);
    if (!post || !comment.body.trim()) continue;
    post.comments.push(comment.body);
    commentCount++;
  }
  const input = {
    request: ctx.prompt,
    board: { title: ctx.boardTitle, description: ctx.boardDescription },
    posts,
  };
  let inputBytes = encoder.encode(JSON.stringify(input)).byteLength;
  if (inputBytes > MAX_BOARD_INPUT_BYTES) throw new AiBoardInputTooLarge();

  let textAttachmentCount = 0;
  let skippedAttachmentCount = 0;
  for (const p of ctx.posts) {
    const target = byId.get(p.id)!;
    for (const file of p.attachments ?? []) {
      // Only read uploads referenced by this post, through app storage. Never fetch links.
      if (!file.key || file.url !== `/api/media/${encodeURIComponent(file.key)}` || !isTextFile(file.type, file.name)) {
        skippedAttachmentCount++;
        continue;
      }
      const remaining = MAX_BOARD_INPUT_BYTES - inputBytes;
      let stored;
      try {
        stored = await getMedia(env, file.key, remaining);
      } catch (err) {
        if (err instanceof MediaReadLimitError) throw new AiBoardInputTooLarge();
        throw err;
      }
      let content = "";
      if (stored && isTextFile(stored.contentType, stored.name)) {
        try {
          content = utf8.decode(stored.bytes);
        } catch {
          // Not a UTF-8 text file even though it has a text filename or MIME type.
        }
      }
      if (!content.trim() || content.includes("\u0000")) {
        skippedAttachmentCount++;
        continue;
      }
      inputBytes += encoder.encode(JSON.stringify(content)).byteLength + 1;
      if (inputBytes > MAX_BOARD_INPUT_BYTES) throw new AiBoardInputTooLarge();
      target.attachments.push(content);
      textAttachmentCount++;
    }
  }
  input.posts = posts.filter((p) => p.title.trim() || p.body.trim() || p.comments.length || p.attachments.length);
  return { input, commentCount, textAttachmentCount, skippedAttachmentCount };
}
