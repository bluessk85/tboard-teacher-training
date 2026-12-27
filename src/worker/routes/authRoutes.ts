import { Hono } from "hono";
import {
  clearOwnerSession,
  createOwnerSession,
  isOwner,
  verifyOwnerPassword,
} from "../lib/auth";
import type { AppEnv } from "../types";
import { consumeAuthAttempt, requestClientKey } from "../lib/rateLimit";

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/health", (c) => c.json({ ok: true, app: c.env.APP_NAME || "TBoard" }));

authRoutes.get("/me", async (c) => {
  const owner = await isOwner(c);
  return c.json({ isOwner: owner });
});

authRoutes.post("/auth/login", async (c) => {
  const limited = await consumeAuthAttempt(
    c.env,
    `owner-login:${requestClientKey(c.req.raw)}`,
  );
  if (!limited.allowed) {
    c.header("Retry-After", String(limited.retryAfter));
    return c.json(
      {
        error: "로그인 시도가 너무 많습니다. 잠시 후 다시 시도하세요.",
        code: "rate_limited",
      },
      429,
    );
  }
  const body = (await c.req.json().catch(() => ({}))) as { password?: string };
  const password = body.password || "";
  if (!(await verifyOwnerPassword(c.env, password))) {
    return c.json({ error: "비밀번호가 올바르지 않습니다." }, 401);
  }
  await createOwnerSession(c);
  return c.json({ ok: true });
});

authRoutes.post("/auth/logout", async (c) => {
  await clearOwnerSession(c);
  return c.json({ ok: true });
});
