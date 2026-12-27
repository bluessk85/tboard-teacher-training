import { Hono } from "hono";
import { cors } from "hono/cors";
import { api } from "./routes/api";
import { createTboardOAuthProvider } from "./mcp/oauth";
import { isMcpPath, mcpPreflightResponse, withMcpBearerFromAliases } from "./mcp";
import type { AppEnv } from "./types";
import { serveSpaWithShareMeta } from "./lib/ogHtml";

const app = new Hono<AppEnv>();

app.use(
  "/api/*",
  cors({
    origin: (origin) => origin || "*",
    credentials: true,
  }),
);

app.use("/api/*", async (c, next) => {
  await next();
  c.res.headers.set("X-Content-Type-Options", "nosniff");
  c.res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  c.res.headers.set("X-Frame-Options", "SAMEORIGIN");
});

app.route("/api", api);

app.all("*", (c) => c.body(null, 404));

function boardSlugFromPath(pathname: string, prefix: "/b/" | "/embed/"): string | null {
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  const slug = decodeURIComponent(rest.split("/")[0] || "").trim();
  return slug || null;
}

/** Default handler for OAuthProvider: OG inject on /b|/embed, else Hono. */
async function appFetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);

  if (request.method === "GET" || request.method === "HEAD") {
    const slug =
      boardSlugFromPath(url.pathname, "/b/") || boardSlugFromPath(url.pathname, "/embed/");
    if (slug) {
      const res = await serveSpaWithShareMeta(request, env, slug);
      if (request.method === "HEAD") {
        return new Response(null, { status: res.status, headers: res.headers });
      }
      return res;
    }
  }

  return app.fetch(request, env, ctx);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (isMcpPath(url.pathname) && request.method === "OPTIONS") {
      return mcpPreflightResponse();
    }
    const req = withMcpBearerFromAliases(request);
    const oauth = createTboardOAuthProvider(url.origin, appFetch);
    return oauth.fetch(req, env, ctx);
  },
};

export { BoardDurableObject } from "./do/BoardDO";
export { DocDurableObject } from "./do/DocDO";
