import type { Hono } from "hono";
import type { AppEnv } from "../types";
import { ID_RE, isOfficeFormat, type OpenOfficeDocument } from "@shared/officeBridge";
import { officeBridgeCall, officeDirectoryCall } from "../lib/officeBridge";

const noStore = { "Cache-Control": "no-store" };
const actions = new Set(["poll", "claim", "reject", "finish", "stop"]);

async function readObject(request: Request, max: number) {
  const raw = await request.text();
  if (raw.length > max) throw Error("Too large");
  const value: unknown = JSON.parse(raw || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Invalid JSON");
  return value as Record<string, unknown>;
}

export function registerOfficeBridgeRoutes(app: Hono<AppEnv>) {
  // Mounted in adminRoutes, which requires an authenticated owner cookie.
  app.post("/office-ai/start", async (c) => {
    const origin = c.req.header("origin");
    const actual = new URL(c.req.url).origin;
    if (origin && origin !== actual) return c.json({ error: "Invalid origin" }, 403, noStore);
    let body: Record<string, unknown>;
    try { body = await readObject(c.req.raw, 2_000); }
    catch { return c.json({ error: "Invalid JSON or size" }, 400, noStore); }
    const format = body.format === undefined ? "hwp" : body.format;
    if (!isOfficeFormat(format)) return c.json({ error: "Invalid office format" }, 400, noStore);
    if (body.discoverable !== undefined && typeof body.discoverable !== "boolean") return c.json({ error: "Invalid mode" }, 400, noStore);
    if ((format !== "hwp" || body.discoverable === true) && origin !== actual) return c.json({ error: "Invalid origin" }, 403, noStore);

    const id = crypto.randomUUID();
    const secret = crypto.randomUUID();
    if (body.discoverable === true) {
      const response = await officeDirectoryCall(c.env, "start", { handle: id, secret, format });
      if (!response.ok) return response;
      const document = await response.json<OpenOfficeDocument>();
      return c.json({ id, secret, expires: document.expires_at, format, discoverable: true, label: document.label }, 201, noStore);
    }
    if (format === "markdown" || format === "mindmap" || format === "pdf" || format === "whiteboard") return c.json({ error: "This editor requires discoverable owner opt-in" }, 400, noStore);
    const response = await officeBridgeCall(c.env, id, "start", { secret, format });
    if (!response.ok) return c.json({ error: "Unable to start" }, 503, noStore);
    const { expires } = await response.json() as { expires: number };
    return c.json({ id, secret, expires, ...(format !== "hwp" ? { format } : {}) }, 201, noStore);
  });

  app.post("/office-ai/:id/:action", async (c) => {
    const origin = c.req.header("origin");
    const actual = new URL(c.req.url).origin;
    if (origin && origin !== actual) return c.json({ error: "Invalid origin" }, 403, noStore);
    const action = c.req.param("action");
    if (!actions.has(action)) return c.json({ error: "Not found" }, 404, noStore);
    let body: Record<string, unknown>;
    try { body = await readObject(c.req.raw, 100_000); }
    catch { return c.json({ error: "Invalid JSON or size" }, 400, noStore); }
    if (body.discoverable !== undefined && typeof body.discoverable !== "boolean") return c.json({ error: "Invalid mode" }, 400, noStore);
    if (((body.format !== undefined && body.format !== "hwp") || body.discoverable === true) && origin !== actual) return c.json({ error: "Invalid origin" }, 403, noStore);
    const id = c.req.param("id");
    if (!ID_RE.test(id)) return c.json({ error: "Invalid session" }, 400, noStore);
    return body.discoverable === true
      ? officeDirectoryCall(c.env, action, { ...body, handle: id })
      : officeBridgeCall(c.env, id, action, body);
  });
}
