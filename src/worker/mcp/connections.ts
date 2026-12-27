import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { McpConnection } from "@shared/mcpConnect";
import { listMcpTokens } from "../db/mcpTokens";

type OAuthConnectionEnv = Env & { OAUTH_PROVIDER?: OAuthHelpers };

function clientNameFromMetadata(metadata: unknown): string {
  if (metadata && typeof metadata === "object") {
    const name = (metadata as { clientName?: unknown }).clientName;
    if (typeof name === "string" && name.trim()) return name.trim().slice(0, 80);
  }
  return "MCP 앱";
}

function isoFromSeconds(seconds: number | undefined): string | null {
  return typeof seconds === "number" && Number.isFinite(seconds)
    ? new Date(seconds * 1000).toISOString()
    : null;
}

/** OAuth grants plus API tokens that have been used at least once. */
export async function listMcpConnections(env: Env): Promise<McpConnection[]> {
  const oauth = (env as OAuthConnectionEnv).OAUTH_PROVIDER;
  const grants = oauth ? (await oauth.listUserGrants("owner", { limit: 100 })).items : [];
  const tokens = await listMcpTokens(env.DB);

  const connections: McpConnection[] = [
    ...grants.map((grant) => ({
      id: `oauth:${grant.id}`,
      kind: "oauth" as const,
      name: clientNameFromMetadata(grant.metadata),
      connectedAt: isoFromSeconds(grant.createdAt) ?? new Date(0).toISOString(),
      lastUsedAt: null,
      expiresAt: isoFromSeconds(grant.expiresAt),
    })),
    ...tokens
      .filter((token) => Boolean(token.lastUsedAt))
      .map((token) => ({
        id: `token:${token.id}`,
        kind: "token" as const,
        name: token.name,
        connectedAt: token.createdAt,
        lastUsedAt: token.lastUsedAt,
        expiresAt: null,
      })),
  ];

  return connections.sort((a, b) => {
    const aTime = Date.parse(a.lastUsedAt ?? a.connectedAt);
    const bTime = Date.parse(b.lastUsedAt ?? b.connectedAt);
    return bTime - aTime;
  });
}