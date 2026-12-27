import type { Context } from "hono";
import type { AppEnv } from "../types";

export function cookieSecure(c: Context<AppEnv>): boolean {
  const url = new URL(c.req.url);
  return url.protocol === "https:";
}
