import { OAuthProvider, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { handleAuthenticatedMcp } from "./index";
import { handleOauthAuthorize } from "./oauthAuthorize";
import { resolveMcpBearer } from "./bearer";

export type OAuthEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };

export function mcpResourceUrl(origin: string): string {
  return `${origin}/mcp`;
}

export function createTboardOAuthProvider(
  origin: string,
  defaultFetch: (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>,
) {
  const resource = mcpResourceUrl(origin);
  return new OAuthProvider<Env>({
    apiRoute: ["/mcp"],
    apiHandler: {
      fetch: (request, env, ctx) => handleAuthenticatedMcp(request, env, ctx),
    },
    defaultHandler: {
      async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (url.pathname === "/oauth/authorize") {
          return handleOauthAuthorize(request, env as OAuthEnv);
        }
        return defaultFetch(request, env, ctx);
      },
    },
    authorizeEndpoint: "/oauth/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    scopesSupported: ["mcp"],
    clientIdMetadataDocumentEnabled: true,
    resourceMetadata: {
      resource,
      // RFC 8414 issuers must be HTTPS. Local `http://localhost` omits this and
      // lets the provider derive metadata from the request (PAT still works).
      ...(origin.startsWith("https:") ? { authorization_servers: [origin] } : {}),
      scopes_supported: ["mcp"],
      bearer_methods_supported: ["header"],
      resource_name: "TBoard",
    },
    resolveExternalToken: async ({ token, env }) => {
      const resolved = await resolveMcpBearer(token, env);
      if (!resolved) return null;
      return {
        props: { source: resolved.source, tokenId: resolved.tokenId, userId: "owner" },
        audience: resource,
      };
    },
  });
}
