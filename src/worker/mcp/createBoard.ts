import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  encodeBoardSlug,
  hashPassword,
  slugify,
  uniqueBoardSlug,
} from "@shared/utils";
import type { BoardRepo } from "../db/repo";

const FORMATS = [
  "wall",
  "columns",
  "grid",
  "stream",
  "rows",
  "timeline",
  "map",
  "table",
  "sandbox",
] as const;

const VISIBILITY = ["public", "private", "password"] as const;
const GUEST_ROLES = ["reader", "commenter", "writer", "moderator"] as const;

function text(s: string): { type: "text"; text: string } {
  return { type: "text", text: s };
}

export function registerCreateBoardTool(
  server: McpServer,
  origin: string,
  repo: BoardRepo,
): void {
  server.registerTool(
    "create_board",
    {
      description:
        "Create a new board (owner-level via MCP key). Returns slug and id for later tools.",
      inputSchema: {
        title: z.string().trim().min(1).describe("Board title"),
        description: z.string().optional().describe("Board description"),
        format: z.enum(FORMATS).optional().describe("Board format (default wall)"),
        visibility: z
          .enum(VISIBILITY)
          .optional()
          .describe("public | private | password (default public)"),
        password: z
          .string()
          .optional()
          .describe("Required when visibility=password; guests must enter it"),
        guest_role: z
          .enum(GUEST_ROLES)
          .optional()
          .describe("reader | commenter | writer | moderator (default writer)"),
      },
    },
    async ({ title, description, format, visibility, password, guest_role }) => {
      const trimmed = title.trim();
      if (!trimmed) {
        return { content: [text("title is required")], isError: true };
      }
      if (visibility === "password" && !password?.trim()) {
        return {
          content: [text('password is required when visibility is "password"')],
          isError: true,
        };
      }
      if (password !== undefined && visibility !== "password") {
        return {
          content: [text('password is only valid when visibility is "password"')],
          isError: true,
        };
      }
      const guestPasswordHash =
        visibility === "password" ? await hashPassword(password!) : null;
      const base = slugify(trimmed);
      const hit = await repo.getBoardBySlug(base);
      const slug = uniqueBoardSlug(
        trimmed,
        hit ? new Set([base]) : new Set(),
        Date.now().toString(36).slice(-4),
      );
      const board = await repo.createBoard({
        title: trimmed,
        description,
        format,
        visibility,
        guestRole: guest_role,
        guestPasswordHash,
        slug,
      });
      const url = `${origin.replace(/\/$/, "")}/b/${encodeBoardSlug(board.slug)}`;
      return {
        content: [
          text(
            [
              `Created board “${board.title}”`,
              `id: ${board.id}`,
              `slug: ${board.slug}`,
              `url: ${url}`,
              `format: ${board.format}`,
              `visibility: ${board.visibility}`,
              `guest_role: ${board.guestRole}`,
            ].join("\n"),
          ),
        ],
      };
    },
  );
}
