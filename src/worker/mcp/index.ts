import { createMcpHandler } from "agents/mcp";
import { createTboardMcpServer } from "./server";

const MCP_CORS_ALLOW_HEADERS =
  "content-type, accept, authorization, x-api-key, mcp-session-id, mcp-protocol-version";

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": MCP_CORS_ALLOW_HEADERS,
  "access-control-expose-headers": "mcp-session-id",
  "access-control-max-age": "86400",
} as const;

export function isMcpPath(pathname: string): boolean {
  return pathname === "/mcp" || pathname.startsWith("/mcp/");
}

export function mcpPreflightResponse(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** Copy x-api-key / ?api_key= onto Authorization so OAuthProvider can resolve them. */
export function withMcpBearerFromAliases(request: Request): Request {
  const url = new URL(request.url);
  if (!isMcpPath(url.pathname)) return request;
  const existing = request.headers.get("authorization");
  if (existing?.toLowerCase().startsWith("bearer ")) return request;
  const headerKey = request.headers.get("x-api-key")?.trim();
  const queryKey = url.searchParams.get("api_key")?.trim();
  const key = headerKey || queryKey;
  if (!key) return request;
  const headers = new Headers(request.headers);
  headers.set("Authorization", `Bearer ${key}`);
  return new Request(request, { headers });
}

export async function handleAuthenticatedMcp(
  req: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  const origin = new URL(req.url).origin;
  const server = createTboardMcpServer(env, origin);
  return createMcpHandler(server, {
    route: "/mcp",
    corsOptions: {
      origin: "*",
      methods: "GET, POST, DELETE, OPTIONS",
      headers: MCP_CORS_ALLOW_HEADERS,
      exposeHeaders: "mcp-session-id",
    },
  })(req, env, ctx);
}
