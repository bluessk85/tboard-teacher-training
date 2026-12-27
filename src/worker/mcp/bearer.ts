import { MCP_TOKEN_PREFIX } from "@shared/mcpConnect";
import { timingSafeEqual } from "@shared/utils";
import { findMcpTokenByHash, sha256Hex, touchMcpToken } from "../db/mcpTokens";

export type McpBearerOk = {
  source: "api_key" | "pat";
  tokenId?: string;
};

export async function resolveMcpBearer(token: string, env: Env): Promise<McpBearerOk | null> {
  const got = token.trim();
  if (!got) return null;

  const expected = env.MCP_API_KEY?.trim();
  if (expected && got.length === expected.length && timingSafeEqual(got, expected)) {
    return { source: "api_key" };
  }

  if (!got.startsWith(MCP_TOKEN_PREFIX)) return null;
  const row = await findMcpTokenByHash(env.DB, await sha256Hex(got));
  if (!row) return null;
  await touchMcpToken(env.DB, row.id);
  return { source: "pat", tokenId: row.id };
}
