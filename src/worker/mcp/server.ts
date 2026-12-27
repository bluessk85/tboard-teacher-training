import { registerOfficeDiscoveryTools } from "./officeTargets";
import { registerOfficeTools } from "./officeTools";
import { registerOfficeDocxTools } from "./officeDocxTools";
import { registerOfficeStructuredTools } from "./officeStructuredTools";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Attachment, Post, PostPosition } from "@shared/types";
import { normalizeAuthorName } from "@shared/utils";
import { validatePostFields } from "@shared/customFields";
import { BoardRepo } from "../db/repo";
import { mapPost } from "../db/mappers";
import { broadcastToBoard } from "../do/BoardDO";
import { fetchLinkPreviewSafe, isHttpUrl } from "../lib/og";
import { getMedia, hasMediaStore } from "../lib/mediaStore";
import { bytesToBase64, fetchUrlAsText, MAX_IMAGE_BYTES } from "./content";
import {
  absoluteUrl,
  formatBoardMarkdown,
  formatPost,
  isImageAttachment,
  isTextishAttachment,
  sectionTitleFor,
} from "./format";
import { isLinkAttachment } from "@shared/attachments";
import { registerAttachFromUrlTool } from "./attachFromUrl";
import { registerCreateBoardTool } from "./createBoard";
import { registerSandboxMapTools } from "./sandboxPages";
import { isCommentsEnabled } from "@shared/boardAccess";
import { boardSettingsFromRow } from "../lib/share";

type TextContent = { type: "text"; text: string };
type ImageContent = { type: "image"; data: string; mimeType: string };
type Content = TextContent | ImageContent;

function text(s: string): TextContent {
  return { type: "text", text: s };
}

async function resolveBoardId(
  repo: BoardRepo,
  slugOrId: string,
): Promise<{ id: string; slug: string; title: string } | null> {
  const bySlug = await repo.getBoardBySlug(slugOrId);
  if (bySlug) return { id: bySlug.id, slug: bySlug.slug, title: bySlug.title };
  const byId = await repo.getBoardById(slugOrId);
  if (byId) return { id: byId.id, slug: byId.slug, title: byId.title };
  return null;
}

async function resolveSectionId(
  repo: BoardRepo,
  boardId: string,
  section?: string | null,
): Promise<{ ok: true; sectionId: string | null } | { ok: false; error: string }> {
  if (section == null || section === "" || section === "null") {
    return { ok: true, sectionId: null };
  }
  const sections = await repo.listSections(boardId);
  const byId = sections.find((s) => s.id === section);
  if (byId) return { ok: true, sectionId: byId.id };
  const byTitle = sections.find((s) => s.title === section);
  if (byTitle) return { ok: true, sectionId: byTitle.id };
  const titles = sections.map((s) => `"${s.title}" (${s.id})`).join(", ") || "(none)";
  return {
    ok: false,
    error: `Section not found: ${section}. Available: ${titles}`,
  };
}

async function buildLinkAttachment(url: string): Promise<Attachment | { error: string }> {
  if (!isHttpUrl(url)) return { error: "link_url must be http(s)" };
  const { preview } = await fetchLinkPreviewSafe(url);
  return {
    key: `link:${Date.now().toString(36)}`,
    name: preview.title || preview.siteName || "링크",
    type: "application/x-link-preview",
    size: 0,
    url,
    preview,
  };
}

function validateMapCoordinates(
  lat: number | null | undefined,
  lng: number | null | undefined,
): string | null {
  if (lat == null && lng == null) return null;
  if (lat == null || lng == null) {
    return "lat and lng must be provided together";
  }
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return "lat must be between -90 and 90";
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return "lng must be between -180 and 180";
  }
  return null;
}

async function loadPostBundle(
  repo: BoardRepo,
  postId: string,
): Promise<{ post: Post; boardSlug: string; boardTitle: string; sectionsTitle?: string } | null> {
  const row = await repo.getPost(postId);
  if (!row) return null;
  const board = await repo.getBoardById(row.board_id);
  if (!board) return null;
  const post = mapPost(row);
  const comments = await repo.listComments([post.id]);
  post.comments = comments;
  const sections = await repo.listSections(board.id);
  return {
    post,
    boardSlug: board.slug,
    boardTitle: board.title,
    sectionsTitle: sectionTitleFor(sections, post.sectionId),
  };
}

async function readMediaBytes(
  env: Env,
  key: string,
): Promise<{ bytes: ArrayBuffer; contentType: string; name?: string } | { error: string }> {
  const obj = await getMedia(env, key);
  if (!obj) {
    return {
      error: hasMediaStore(env)
        ? `Media not found for key: ${key}`
        : "Media storage is not configured. Attachment metadata/URLs are still available via get_post.",
    };
  }
  return { bytes: obj.bytes, contentType: obj.contentType, name: obj.name };
}

function registerWriteTools(server: McpServer, env: Env, origin: string, repo: BoardRepo) {
  server.registerTool(
    "create_post",
    {
      description:
        "Create a published post on a board (owner-level via MCP key). Optionally attach a link card and/or map lat/lng.",
      inputSchema: {
        board: z.string().describe("Board slug or id"),
        title: z.string().optional().describe("Post title"),
        body: z.string().optional().describe("Post body markdown/text"),
        section: z
          .string()
          .optional()
          .describe("Section id or exact title (omit for uncategorized)"),
        author_name: z.string().optional().describe("Author display name (default: MCP)"),
        color: z.string().optional().describe("Post color hex, e.g. #fff8e7"),
        link_url: z.string().url().optional().describe("Optional URL to attach as link preview card"),
        lat: z
          .number()
          .min(-90)
          .max(90)
          .optional()
          .describe("Map latitude (-90…90; requires lng)"),
        lng: z
          .number()
          .min(-180)
          .max(180)
          .optional()
          .describe("Map longitude (-180…180; requires lat"),
        fields: z
          .record(z.string(), z.union([z.string(), z.number(), z.null()]))
          .optional()
          .describe("Custom field values keyed by field def id"),
      },
    },
    async ({ board, title, body, section, author_name, color, link_url, lat, lng, fields }) => {
      const mapError = validateMapCoordinates(lat, lng);
      if (mapError) return { content: [text(mapError)], isError: true };
      const ref = await resolveBoardId(repo, board);
      if (!ref) return { content: [text(`Board not found: ${board}`)], isError: true };
      const sec = await resolveSectionId(repo, ref.id, section);
      if (!sec.ok) return { content: [text(sec.error)], isError: true };

      const boardRow = await repo.getBoardById(ref.id);
      const settings = boardSettingsFromRow(boardRow?.settings_json || "{}");
      const fieldsResult = validatePostFields(settings.customFields, fields ?? {});
      if (!fieldsResult.ok) {
        return {
          content: [text(`invalid_fields: ${fieldsResult.error}`)],
          isError: true,
        };
      }

      const attachments: Attachment[] = [];
      if (link_url) {
        const link = await buildLinkAttachment(link_url);
        if ("error" in link) {
          return { content: [text(link.error)], isError: true };
        }
        attachments.push(link);
      }

      const position: PostPosition = { order: Date.now() };
      if (lat != null && lng != null) {
        position.lat = lat;
        position.lng = lng;
      }

      const post = await repo.createPost({
        boardId: ref.id,
        sectionId: sec.sectionId,
        authorName: normalizeAuthorName(author_name || "MCP"),
        authorKey: "mcp",
        title: title || "",
        body: body || "",
        color,
        attachments,
        position,
        status: "published",
        fields: fieldsResult.fields,
      });
      post.comments = [];
      post.reactions = [];
      await broadcastToBoard(env, ref.id, { type: "post.created", post });

      return {
        content: [
          text(
            [
              `Created post on “${ref.title}” (${ref.slug})`,
              `post_id: ${post.id}`,
              "",
              formatPost(origin, post, {
                sectionTitle: sectionTitleFor(await repo.listSections(ref.id), post.sectionId),
              }),
            ].join("\n"),
          ),
        ],
      };
    },
  );

  server.registerTool(
    "update_post",
    {
      description:
        "Update an existing post (title, body, section, author, color, link card, map position). Only provided fields change.",
      inputSchema: {
        post_id: z.string(),
        title: z.string().optional(),
        body: z.string().optional(),
        section: z
          .string()
          .nullable()
          .optional()
          .describe("Section id/title, or null to clear section"),
        author_name: z.string().optional(),
        color: z.string().optional(),
        link_url: z
          .string()
          .url()
          .optional()
          .describe("Replace/add link preview with this URL"),
        clear_link: z.boolean().optional().describe("Remove existing link preview attachment"),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
        clear_map: z.boolean().optional().describe("Remove lat/lng from position"),
        fields: z
          .record(z.string(), z.union([z.string(), z.number(), z.null()]))
          .optional()
          .describe("Replace custom field values (keyed by def id)"),
      },
    },
    async (args) => {
      const row = await repo.getPost(args.post_id);
      if (!row) {
        return { content: [text(`Post not found: ${args.post_id}`)], isError: true };
      }
      let sectionId: string | null | undefined = undefined;
      if (args.section !== undefined) {
        if (args.section === null) {
          sectionId = null;
        } else {
          const sec = await resolveSectionId(repo, row.board_id, args.section);
          if (!sec.ok) return { content: [text(sec.error)], isError: true };
          sectionId = sec.sectionId;
        }
      }

      let attachments: Attachment[] | undefined;
      const current = mapPost(row);
      if (args.clear_link || args.link_url) {
        attachments = (current.attachments || []).filter(
          (a) => a.type !== "application/x-link-preview",
        );
        if (args.link_url) {
          const link = await buildLinkAttachment(args.link_url);
          if ("error" in link) {
            return { content: [text(link.error)], isError: true };
          }
          attachments.push(link);
        }
      }

      let position: PostPosition | undefined;
      if (args.clear_map) {
        position = { ...(current.position || {}) };
        delete position.lat;
        delete position.lng;
      } else if (args.lat != null || args.lng != null) {
        const nextLat = args.lat ?? current.position?.lat;
        const nextLng = args.lng ?? current.position?.lng;
        const mapError = validateMapCoordinates(nextLat, nextLng);
        if (mapError) return { content: [text(mapError)], isError: true };
        position = {
          ...(current.position || {}),
          lat: nextLat,
          lng: nextLng,
        };
      }

      let fields: Record<string, string | number | null> | undefined;
      if (args.fields !== undefined) {
        const boardRow = await repo.getBoardById(row.board_id);
        const settings = boardSettingsFromRow(boardRow?.settings_json || "{}");
        const fieldsResult = validatePostFields(settings.customFields, args.fields);
        if (!fieldsResult.ok) {
          return {
            content: [text(`invalid_fields: ${fieldsResult.error}`)],
            isError: true,
          };
        }
        fields = fieldsResult.fields;
      }

      const post = await repo.updatePost(args.post_id, {
        title: args.title,
        body: args.body,
        authorName:
          args.author_name !== undefined ? normalizeAuthorName(args.author_name) : undefined,
        color: args.color,
        sectionId,
        attachments,
        position,
        fields,
      });
      if (!post) {
        return { content: [text(`Post not found: ${args.post_id}`)], isError: true };
      }
      const comments = await repo.listComments([post.id]);
      post.comments = comments;
      await broadcastToBoard(env, row.board_id, { type: "post.updated", post });

      const board = await repo.getBoardById(row.board_id);
      const sections = await repo.listSections(row.board_id);
      return {
        content: [
          text(
            [
              `Updated post ${post.id} on “${board?.title || row.board_id}”`,
              "",
              formatPost(origin, post, {
                sectionTitle: sectionTitleFor(sections, post.sectionId),
              }),
            ].join("\n"),
          ),
        ],
      };
    },
  );

  server.registerTool(
    "delete_post",
    {
      description: "Permanently delete a post and its comments/reactions. Requires confirm=true.",
      inputSchema: {
        post_id: z.string(),
        confirm: z.boolean().describe("Must be true to delete"),
      },
    },
    async ({ post_id, confirm }) => {
      if (!confirm) {
        return {
          content: [text("Refused: pass confirm=true to delete a post.")],
          isError: true,
        };
      }
      const existing = await repo.getPost(post_id);
      if (!existing) {
        return { content: [text(`Post not found: ${post_id}`)], isError: true };
      }
      const boardId = await repo.deletePost(post_id);
      if (!boardId) {
        return { content: [text(`Post not found: ${post_id}`)], isError: true };
      }
      await broadcastToBoard(env, boardId, { type: "post.deleted", postId: post_id });
      return {
        content: [
          text(`Deleted post ${post_id} (title: ${existing.title || "(제목 없음)"})`),
        ],
      };
    },
  );

  server.registerTool(
    "add_comment",
    {
      description: "Add a comment to a post.",
      inputSchema: {
        post_id: z.string(),
        body: z.string().trim().min(1).describe("Comment text"),
        author_name: z.string().optional().describe("Default: MCP"),
      },
    },
    async ({ post_id, body, author_name }) => {
      const commentBody = body.trim();
      if (!commentBody) {
        return { content: [text("comment body is required")], isError: true };
      }
      const existing = await repo.getPost(post_id);
      if (!existing) {
        return { content: [text(`Post not found: ${post_id}`)], isError: true };
      }
      const board = await repo.getBoardById(existing.board_id);
      if (!board) {
        return { content: [text(`Board not found for post: ${post_id}`)], isError: true };
      }
      // Same as owner UI: commentsEnabled false blocks everyone (no freeze-style bypass).
      const settings = boardSettingsFromRow(board.settings_json);
      if (!isCommentsEnabled(settings)) {
        return {
          content: [text("Comments disabled on this board (comments_disabled).")],
          isError: true,
        };
      }
      const comment = await repo.createComment(
        post_id,
        normalizeAuthorName(author_name || "MCP"),
        commentBody.slice(0, 2000),
      );
      await broadcastToBoard(env, existing.board_id, { type: "comment.created", comment });
      return {
        content: [
          text(
            `Comment added on post ${post_id}\ncomment_id: ${comment.id}\n${comment.authorName}: ${comment.body}`,
          ),
        ],
      };
    },
  );

  server.registerTool(
    "delete_comment",
    {
      description: "Delete a comment. Requires confirm=true.",
      inputSchema: {
        comment_id: z.string(),
        confirm: z.boolean().describe("Must be true to delete"),
      },
    },
    async ({ comment_id, confirm }) => {
      if (!confirm) {
        return {
          content: [text("Refused: pass confirm=true to delete a comment.")],
          isError: true,
        };
      }
      const result = await repo.deleteComment(comment_id);
      if (!result) {
        return { content: [text(`Comment not found: ${comment_id}`)], isError: true };
      }
      await broadcastToBoard(env, result.boardId, {
        type: "comment.deleted",
        commentId: comment_id,
        postId: result.postId,
      });
      return { content: [text(`Deleted comment ${comment_id} on post ${result.postId}`)] };
    },
  );

  server.registerTool(
    "create_section",
    {
      description: "Create a section on a board (when sections are used).",
      inputSchema: {
        board: z.string().describe("Board slug or id"),
        title: z.string().trim().min(1).describe("Section title"),
      },
    },
    async ({ board, title }) => {
      const titleText = title.trim();
      if (!titleText) {
        return { content: [text("section title is required")], isError: true };
      }
      const ref = await resolveBoardId(repo, board);
      if (!ref) return { content: [text(`Board not found: ${board}`)], isError: true };
      const section = await repo.createSection(ref.id, titleText);
      await broadcastToBoard(env, ref.id, { type: "section.created", section });
      return {
        content: [
          text(
            `Created section “${section.title}” on ${ref.slug}\nsection_id: ${section.id}`,
          ),
        ],
      };
    },
  );

  server.registerTool(
    "rename_section",
    {
      description: "Rename a section by id.",
      inputSchema: {
        section_id: z.string(),
        title: z.string().trim().min(1),
      },
    },
    async ({ section_id, title }) => {
      const titleText = title.trim();
      if (!titleText) {
        return { content: [text("section title is required")], isError: true };
      }
      const section = await repo.updateSection(section_id, { title: titleText });
      if (!section) {
        return { content: [text(`Section not found: ${section_id}`)], isError: true };
      }
      await broadcastToBoard(env, section.boardId, { type: "section.updated", section });
      return {
        content: [text(`Renamed section ${section.id} → “${section.title}”`)],
      };
    },
  );

  server.registerTool(
    "delete_section",
    {
      description:
        "Delete a section. Posts remain (section cleared). Requires confirm=true.",
      inputSchema: {
        section_id: z.string(),
        confirm: z.boolean().describe("Must be true to delete"),
      },
    },
    async ({ section_id, confirm }) => {
      if (!confirm) {
        return {
          content: [text("Refused: pass confirm=true to delete a section.")],
          isError: true,
        };
      }
      const boardId = await repo.deleteSection(section_id);
      if (!boardId) {
        return { content: [text(`Section not found: ${section_id}`)], isError: true };
      }
      await broadcastToBoard(env, boardId, {
        type: "section.deleted",
        sectionId: section_id,
      });
      return { content: [text(`Deleted section ${section_id}`)] };
    },
  );
}

export function createTboardMcpServer(env: Env, origin: string): McpServer {
  const server = new McpServer({
    name: "tboard",
    version: "1.0.0",
  });
  const repo = new BoardRepo(env.DB);

  server.registerTool(
    "list_boards",
    {
      description: "List all TBoard boards (title, slug, format, visibility, updatedAt).",
      inputSchema: {},
    },
    async () => {
      const boards = await repo.listBoards();
      const lines = boards.map(
        (b) =>
          `- ${b.title} (slug: ${b.slug}, format: ${b.format}, visibility: ${b.visibility}, updated: ${b.updatedAt})`,
      );
      return {
        content: [
          text(
            boards.length
              ? `Boards (${boards.length}):\n${lines.join("\n")}`
              : "No boards found.",
          ),
        ],
      };
    },
  );

  server.registerTool(
    "get_board",
    {
      description:
        "Get a full board as markdown: sections, posts, comments, link previews, and attachment metadata/URLs. Pass board slug or id.",
      inputSchema: {
        slug_or_id: z.string().describe("Board slug or id"),
      },
    },
    async ({ slug_or_id }) => {
      const ref = await resolveBoardId(repo, slug_or_id);
      if (!ref) {
        return { content: [text(`Board not found: ${slug_or_id}`)], isError: true };
      }
      const snap = await repo.getSnapshot(ref.id, {
        isOwner: true,
        authorKey: "mcp",
        canWrite: false,
      });
      if (!snap) {
        return { content: [text(`Board not found: ${slug_or_id}`)], isError: true };
      }
      return { content: [text(formatBoardMarkdown(origin, snap))] };
    },
  );

  server.registerTool(
    "search_posts",
    {
      description:
        "Search posts by title, body, or author name. Optionally limit to one board (slug or id).",
      inputSchema: {
        query: z.string().trim().min(1).describe("Search query"),
        board: z.string().optional().describe("Optional board slug or id"),
        limit: z.number().int().min(1).max(50).optional().describe("Max results (default 20)"),
      },
    },
    async ({ query, board, limit }) => {
      const searchQuery = query.trim();
      if (!searchQuery) {
        return { content: [text("search query is required")], isError: true };
      }
      let boardId: string | undefined;
      if (board) {
        const ref = await resolveBoardId(repo, board);
        if (!ref) {
          return { content: [text(`Board not found: ${board}`)], isError: true };
        }
        boardId = ref.id;
      }
      const hits = await repo.searchPosts({ query: searchQuery, boardId, limit });
      if (!hits.length) {
        return { content: [text(`No posts matched “${searchQuery}”.`)] };
      }
      const parts = hits.map((h, i) => {
        const excerpt = (h.post.body || "").replace(/\s+/g, " ").slice(0, 180);
        return [
          `${i + 1}. [${h.boardTitle} / ${h.boardSlug}] ${h.post.title || "(제목 없음)"}`,
          `   post_id: ${h.post.id}`,
          `   author: ${h.post.authorName || "익명"} · updated: ${h.post.updatedAt}`,
          excerpt ? `   excerpt: ${excerpt}` : null,
        ]
          .filter(Boolean)
          .join("\n");
      });
      return {
        content: [
          text(`Search “${searchQuery}” — ${hits.length} result(s):\n\n${parts.join("\n\n")}`),
        ],
      };
    },
  );

  server.registerTool(
    "get_post",
    {
      description:
        "Get one post with comments and attachment details. Set include_images=true to embed image bytes (requires R2).",
      inputSchema: {
        post_id: z.string().describe("Post id"),
        include_images: z
          .boolean()
          .optional()
          .describe("Embed image attachments as MCP image content (default false)"),
      },
    },
    async ({ post_id, include_images }) => {
      const bundle = await loadPostBundle(repo, post_id);
      if (!bundle) {
        return { content: [text(`Post not found: ${post_id}`)], isError: true };
      }
      const md = [
        `# Board: ${bundle.boardTitle} (${bundle.boardSlug})`,
        "",
        formatPost(origin, bundle.post, { sectionTitle: bundle.sectionsTitle }),
      ].join("\n");

      const content: Content[] = [text(md)];
      if (include_images) {
        for (const a of bundle.post.attachments || []) {
          if (!isImageAttachment(a) || !a.key) continue;
          const media = await readMediaBytes(env, a.key);
          if ("error" in media) {
            content.push(text(`[image ${a.name || a.key}] ${media.error}`));
            continue;
          }
          if (media.bytes.byteLength > MAX_IMAGE_BYTES) {
            content.push(
              text(
                `[image ${a.name || a.key}] too large (${media.bytes.byteLength} bytes). Use url: ${absoluteUrl(origin, a.url)}`,
              ),
            );
            continue;
          }
          content.push({
            type: "image",
            data: bytesToBase64(media.bytes),
            mimeType: media.contentType.startsWith("image/")
              ? media.contentType
              : a.type || "image/jpeg",
          });
          content.push(text(`[embedded image] ${a.name || a.key}`));
        }
      }
      return { content };
    },
  );

  server.registerTool(
    "read_attachment",
    {
      description:
        "Read a post attachment: images as MCP image content (R2), text files as text, link previews by fetching the URL page text. PDF returns metadata + URL only.",
      inputSchema: {
        post_id: z.string().describe("Post id"),
        index: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Attachment index (default 0)"),
        fetch_link: z
          .boolean()
          .optional()
          .describe("For link cards, fetch page text (default true)"),
      },
    },
    async ({ post_id, index, fetch_link }) => {
      const bundle = await loadPostBundle(repo, post_id);
      if (!bundle) {
        return { content: [text(`Post not found: ${post_id}`)], isError: true };
      }
      const attachments = bundle.post.attachments || [];
      const i = index ?? 0;
      const a = attachments[i];
      if (!a) {
        return {
          content: [
            text(
              `No attachment at index ${i}. This post has ${attachments.length} attachment(s).`,
            ),
          ],
          isError: true,
        };
      }
      return readOneAttachment(env, origin, a, i, fetch_link !== false);
    },
  );

  server.registerTool(
    "fetch_url",
    {
      description:
        "Fetch an http(s) URL and return readable text (HTML stripped). Use for link cards or external pages referenced on a board.",
      inputSchema: {
        url: z.string().url().describe("http(s) URL to fetch"),
        max_chars: z.number().int().min(1000).max(80_000).optional(),
      },
    },
    async ({ url, max_chars }) => {
      const res = await fetchUrlAsText(url, { maxChars: max_chars });
      if (!res.ok) {
        return { content: [text(`Failed to fetch ${url}: ${res.error}`)], isError: true };
      }
      return {
        content: [text(`URL: ${url}\nContent-Type: ${res.contentType}\n\n${res.text}`)],
      };
    },
  );

  registerOfficeDiscoveryTools(server, env);
  registerOfficeTools(server, env);
  registerOfficeDocxTools(server, env);
  registerOfficeStructuredTools(server, env);
  registerCreateBoardTool(server, origin, repo);
  registerAttachFromUrlTool(server, env, origin, repo);
  registerWriteTools(server, env, origin, repo);
  registerSandboxMapTools(server, env, repo, resolveBoardId);

  return server;
}

async function readOneAttachment(
  env: Env,
  origin: string,
  a: Attachment,
  index: number,
  fetchLink: boolean,
): Promise<{ content: Content[]; isError?: boolean }> {
  const header = `Attachment #${index}: ${a.name || a.key}\ntype: ${a.type}\nsize: ${a.size}`;

  if (isLinkAttachment(a)) {
    const url = absoluteUrl(origin, a.url || a.preview?.url);
    const meta = [
      header,
      url ? `url: ${url}` : null,
      a.preview?.title ? `title: ${a.preview.title}` : null,
      a.preview?.siteName ? `site: ${a.preview.siteName}` : null,
      a.preview?.description ? `description: ${a.preview.description}` : null,
      a.preview?.image ? `og_image: ${absoluteUrl(origin, a.preview.image)}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    if (!fetchLink || !url) {
      return { content: [text(meta)] };
    }
    const fetched = await fetchUrlAsText(url);
    if (!fetched.ok) {
      return { content: [text(`${meta}\n\n(fetch failed: ${fetched.error})`)] };
    }
    return {
      content: [text(`${meta}\n\n--- page text ---\n${fetched.text}`)],
    };
  }

  if (isImageAttachment(a)) {
    if (!a.key) {
      return { content: [text(`${header}\nNo media key. url: ${absoluteUrl(origin, a.url)}`)] };
    }
    const media = await readMediaBytes(env, a.key);
    if ("error" in media) {
      return {
        content: [text(`${header}\nurl: ${absoluteUrl(origin, a.url)}\n${media.error}`)],
      };
    }
    if (media.bytes.byteLength > MAX_IMAGE_BYTES) {
      return {
        content: [
          text(
            `${header}\nImage too large to embed (${media.bytes.byteLength} bytes).\nurl: ${absoluteUrl(origin, a.url)}`,
          ),
        ],
      };
    }
    return {
      content: [
        text(header),
        {
          type: "image",
          data: bytesToBase64(media.bytes),
          mimeType: media.contentType.startsWith("image/")
            ? media.contentType
            : a.type || "image/jpeg",
        },
      ],
    };
  }

  if (isTextishAttachment(a) && a.key) {
    const media = await readMediaBytes(env, a.key);
    if ("error" in media) {
      return {
        content: [text(`${header}\nurl: ${absoluteUrl(origin, a.url)}\n${media.error}`)],
      };
    }
    const raw = new TextDecoder("utf-8", { fatal: false }).decode(media.bytes);
    const body = raw.length > 60_000 ? `${raw.slice(0, 60_000)}\n\n…[truncated]` : raw;
    return { content: [text(`${header}\n\n--- file text ---\n${body}`)] };
  }

  if (a.type === "application/pdf" || /\.pdf$/i.test(a.name || "")) {
    return {
      content: [
        text(
          `${header}\nurl: ${absoluteUrl(origin, a.url)}\n\nPDF text extraction is not available in this MCP yet. Open the URL or download the file separately.`,
        ),
      ],
    };
  }

  return {
    content: [
      text(
        `${header}\nurl: ${absoluteUrl(origin, a.url)}\nkey: ${a.key}\n\nBinary attachment — metadata and URL only.`,
      ),
    ],
  };
}
