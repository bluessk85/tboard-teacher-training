import { nowIso, uid } from "@shared/utils";
import { MCP_TOKEN_PREFIX } from "@shared/mcpConnect";

export type McpTokenPublic = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
};

type McpTokenRow = {
  id: string;
  name: string;
  token_hash: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
};

export const MCP_TOKEN_NAME_MAX = 64;

function mapToken(row: McpTokenRow): McpTokenPublic {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function generateMcpTokenSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${MCP_TOKEN_PREFIX}${hex}`;
}

export function normalizeMcpTokenName(raw: string | null | undefined): string {
  const name = (raw ?? "").trim().slice(0, MCP_TOKEN_NAME_MAX);
  return name || "토큰";
}

export async function listMcpTokens(db: D1Database): Promise<McpTokenPublic[]> {
  const { results } = await db
    .prepare(
      "SELECT id, name, token_hash, prefix, created_at, last_used_at FROM mcp_tokens ORDER BY created_at DESC",
    )
    .all<McpTokenRow>();
  return (results || []).map(mapToken);
}

export async function createMcpToken(
  db: D1Database,
  name: string,
): Promise<{ token: string; record: McpTokenPublic }> {
  const token = generateMcpTokenSecret();
  const id = uid("mcpt");
  const createdAt = nowIso();
  const record: McpTokenPublic = {
    id,
    name: normalizeMcpTokenName(name),
    prefix: token.slice(0, 12),
    createdAt,
    lastUsedAt: null,
  };
  await db
    .prepare(
      "INSERT INTO mcp_tokens (id, name, token_hash, prefix, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, NULL)",
    )
    .bind(record.id, record.name, await sha256Hex(token), record.prefix, record.createdAt)
    .run();
  return { token, record };
}

export async function deleteMcpToken(db: D1Database, id: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM mcp_tokens WHERE id = ?").bind(id).run();
  return (result.meta.changes ?? 0) > 0;
}

export async function findMcpTokenByHash(
  db: D1Database,
  tokenHash: string,
): Promise<McpTokenRow | null> {
  return db
    .prepare(
      "SELECT id, name, token_hash, prefix, created_at, last_used_at FROM mcp_tokens WHERE token_hash = ?",
    )
    .bind(tokenHash)
    .first<McpTokenRow>();
}

export async function touchMcpToken(db: D1Database, id: string): Promise<void> {
  await db
    .prepare("UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?")
    .bind(nowIso(), id)
    .run();
}
