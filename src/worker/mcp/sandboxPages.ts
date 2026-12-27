import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { BoardRepo } from "../db/repo";
import { broadcastToBoard } from "../do/BoardDO";

type TextContent = { type: "text"; text: string };

function text(s: string): TextContent {
  return { type: "text", text: s };
}

type ResolveBoard = (
  repo: BoardRepo,
  slugOrId: string,
) => Promise<{ id: string; slug: string; title: string } | null>;

/** Sandbox pages + map pin listing. create_post already accepts lat/lng. */
export function registerSandboxMapTools(
  server: McpServer,
  env: Env,
  repo: BoardRepo,
  resolveBoardId: ResolveBoard,
): void {
  server.registerTool(
    "list_board_pages",
    {
      description:
        "List sandbox pages for a board (id, title, position). Empty for non-sandbox boards.",
      inputSchema: {
        board: z.string().describe("Board slug or id"),
      },
    },
    async ({ board }) => {
      const ref = await resolveBoardId(repo, board);
      if (!ref) return { content: [text(`Board not found: ${board}`)], isError: true };
      const pages = await repo.listBoardPages(ref.id);
      if (!pages.length) {
        return {
          content: [
            text(
              `Board “${ref.title}” (${ref.slug}) has no sandbox pages. (Non-sandbox formats usually have none.)`,
            ),
          ],
        };
      }
      const lines = pages.map(
        (p, i) => `${i + 1}. ${p.title} (id: ${p.id}, position: ${p.position})`,
      );
      return {
        content: [
          text(`Sandbox pages on “${ref.title}” (${ref.slug}):\n${lines.join("\n")}`),
        ],
      };
    },
  );

  server.registerTool(
    "create_board_page",
    {
      description:
        "Create a sandbox page on a board. Prefer sandbox-format boards; other formats still store the page row.",
      inputSchema: {
        board: z.string().describe("Board slug or id"),
        title: z.string().trim().min(1).describe("Page title"),
      },
    },
    async ({ board, title }) => {
      const titleText = title.trim();
      if (!titleText) {
        return { content: [text("page title is required")], isError: true };
      }
      const ref = await resolveBoardId(repo, board);
      if (!ref) return { content: [text(`Board not found: ${board}`)], isError: true };
      const page = await repo.createBoardPage(ref.id, titleText);
      await broadcastToBoard(env, ref.id, { type: "board_page.created", page });
      return {
        content: [
          text(
            [
              `Created sandbox page on “${ref.title}” (${ref.slug})`,
              `page_id: ${page.id}`,
              `title: ${page.title}`,
              `position: ${page.position}`,
            ].join("\n"),
          ),
        ],
      };
    },
  );

  server.registerTool(
    "list_map_pins",
    {
      description:
        "List posts that have map lat/lng position on a board (pins). Use create_post with lat/lng to add pins.",
      inputSchema: {
        board: z.string().describe("Board slug or id"),
      },
    },
    async ({ board }) => {
      const ref = await resolveBoardId(repo, board);
      if (!ref) return { content: [text(`Board not found: ${board}`)], isError: true };
      const snap = await repo.getSnapshot(ref.id, {
        isOwner: true,
        authorKey: "mcp",
        canWrite: false,
      });
      if (!snap) return { content: [text(`Board not found: ${board}`)], isError: true };
      const pins = snap.posts.filter(
        (p) => typeof p.position?.lat === "number" && typeof p.position?.lng === "number",
      );
      if (!pins.length) {
        return {
          content: [
            text(
              `No map pins on “${ref.title}” (${ref.slug}). Add with create_post lat/lng.`,
            ),
          ],
        };
      }
      const lines = pins.map((p, i) => {
        const title = p.title || "(제목 없음)";
        return `${i + 1}. ${title} — lat ${p.position.lat}, lng ${p.position.lng} (post_id: ${p.id})`;
      });
      return {
        content: [
          text(`Map pins on “${ref.title}” (${ref.slug}) — ${pins.length}:\n${lines.join("\n")}`),
        ],
      };
    },
  );
}
