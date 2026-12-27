/* eslint-disable */
// Generated-style Env bindings for Cloudflare Workers.
interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  MEDIA?: R2Bucket;
  /** File bytes when R2 is not entitled. */
  MEDIA_KV?: KVNamespace;
  SESSIONS: KVNamespace;
  /** OAuth grants/clients for MCP (`@cloudflare/workers-oauth-provider`). Same store as SESSIONS. */
  OAUTH_KV: KVNamespace;
  BOARD_DO: DurableObjectNamespace;
  DOC_DO: DurableObjectNamespace;
  APP_NAME: string;
  OWNER_PASSWORD_HASH?: string;
  OWNER_PASSWORD?: string;
  SESSION_SECRET?: string;
  /** Optional legacy Bearer key for remote MCP (/mcp). Minted tokens and OAuth also work. */
  MCP_API_KEY?: string;
  /** Distributed rate limit for owner login and OAuth password attempts. */
  AUTH_RATE_LIMITER?: RateLimit;
  /** Cloudflare Workers AI binding (free daily Neurons tier). */
  AI?: Ai;
  /** Optional Workers AI model override (e.g. @cf/google/gemma-4-26b-a4b-it). */
  AI_MODEL?: string;
}
