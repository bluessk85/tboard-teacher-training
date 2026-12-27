import { OfficeDocumentDirectory } from "./OfficeDocumentDirectory";
import { OfficeBridgeState } from "./OfficeBridgeState";
import * as Y from "yjs";
import { base64ToBytes, bytesToBase64 } from "@shared/docYjs";

type SocketMeta = { canWrite: boolean; name: string };

type PersistEnv = {
  DB: D1Database;
};

/**
 * Yjs fan-in/fan-out for one doc page. Snapshots to D1 (yjs_state) on a debounce.
 * Protocol (JSON text frames):
 *   { type: "hello", pageId }
 *   { type: "sync", update: base64 }     // full or incremental from server
 *   { type: "update", update: base64 }   // client → server / server → peers
 *   { type: "awareness", update: base64 }
 *   { type: "ping" } / "pong"
 */
export class DocDurableObject {
  private office = new OfficeBridgeState();
  private officeDirectory?: OfficeDocumentDirectory;
  private ydoc = new Y.Doc();
  private pageId: string | null = null;
  private loaded = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private awareness = new Map<WebSocket, string>();

  constructor(
    private ctx: DurableObjectState,
    private env: PersistEnv,
  ) {
    this.ydoc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "remote" || origin === "load") return;
      this.broadcastUpdate(update, null);
      this.scheduleSave();
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/office-discovery/")) return (this.officeDirectory ??= new OfficeDocumentDirectory()).fetch(request);
    if (url.pathname.startsWith("/office-ai/")) return this.office.fetch(request);
    const pageId = url.searchParams.get("pageId") || url.pathname.split("/").pop() || "";
    if (!pageId) return new Response("pageId required", { status: 400 });

    await this.ensureLoaded(pageId);

    if (request.headers.get("Upgrade") === "websocket") {
      const canWrite = url.searchParams.get("write") === "1";
      const name = url.searchParams.get("name") || (canWrite ? "편집자" : "손님");
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ canWrite, name } satisfies SocketMeta);
      server.send(JSON.stringify({ type: "hello", pageId }));
      const full = Y.encodeStateAsUpdate(this.ydoc);
      server.send(JSON.stringify({ type: "sync", update: bytesToBase64(full) }));
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === "POST" && url.pathname.endsWith("/snapshot")) {
      const body = (await request.json().catch(() => null)) as { contentJson?: string } | null;
      await this.persist(body?.contentJson);
      return Response.json({ ok: true });
    }

    if (request.method === "GET" && url.pathname.endsWith("/state")) {
      return Response.json({
        yjsState: bytesToBase64(Y.encodeStateAsUpdate(this.ydoc)),
      });
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string") return;
    if (message === "ping") {
      ws.send("pong");
      return;
    }
    let msg: { type?: string; update?: string };
    try {
      msg = JSON.parse(message) as { type?: string; update?: string };
    } catch {
      return;
    }
    const meta = (ws.deserializeAttachment() || {}) as SocketMeta;
    if (msg.type === "update" && typeof msg.update === "string") {
      if (!meta.canWrite) return;
      try {
        const bytes = base64ToBytes(msg.update);
        Y.applyUpdate(this.ydoc, bytes, "remote");
        this.broadcastUpdate(bytes, ws);
        this.scheduleSave();
      } catch (err) {
        console.error("doc yjs update failed", err);
      }
      return;
    }
    if (msg.type === "awareness" && typeof msg.update === "string") {
      this.awareness.set(ws, msg.update);
      for (const peer of this.ctx.getWebSockets()) {
        if (peer === ws) continue;
        try {
          peer.send(JSON.stringify({ type: "awareness", update: msg.update, name: meta.name }));
        } catch {
          /* closed */
        }
      }
    }
  }

  webSocketClose(ws: WebSocket) {
    this.awareness.delete(ws);
  }

  webSocketError(ws: WebSocket) {
    this.awareness.delete(ws);
  }

  private broadcastUpdate(update: Uint8Array, except: WebSocket | null) {
    const payload = JSON.stringify({ type: "update", update: bytesToBase64(update) });
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === except) continue;
      try {
        peer.send(payload);
      } catch {
        /* closed */
      }
    }
  }

  private scheduleSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.persist();
    }, 800);
  }

  private async ensureLoaded(pageId: string) {
    if (this.loaded && this.pageId === pageId) return;
    this.pageId = pageId;
    const row = await this.env.DB.prepare(
      "SELECT yjs_state FROM doc_pages WHERE id = ?",
    )
      .bind(pageId)
      .first<{ yjs_state: string | null }>();
    if (row?.yjs_state) {
      try {
        Y.applyUpdate(this.ydoc, base64ToBytes(row.yjs_state), "load");
      } catch (err) {
        console.error("doc yjs load failed", err);
      }
    }
    this.loaded = true;
  }

  private async persist(contentJson?: string) {
    if (!this.pageId) return;
    const yjsState = bytesToBase64(Y.encodeStateAsUpdate(this.ydoc));
    const now = new Date().toISOString();
    if (contentJson !== undefined) {
      await this.env.DB.prepare(
        "UPDATE doc_pages SET yjs_state = ?, content_json = ?, schema_version = 1, updated_at = ? WHERE id = ?",
      )
        .bind(yjsState, contentJson, now, this.pageId)
        .run();
      await this.env.DB.prepare(
        `INSERT INTO doc_search (page_id, title, body, updated_at)
         VALUES (?, COALESCE((SELECT title FROM doc_pages WHERE id = ?), ''), ?, ?)
         ON CONFLICT(page_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
      )
        .bind(this.pageId, this.pageId, contentJson.slice(0, 20000), now)
        .run();
    } else {
      await this.env.DB.prepare(
        "UPDATE doc_pages SET yjs_state = ?, schema_version = 1, updated_at = ? WHERE id = ?",
      )
        .bind(yjsState, now, this.pageId)
        .run();
    }
  }
}

export async function getDocStub(env: { DOC_DO: DurableObjectNamespace }, pageId: string) {
  return env.DOC_DO.get(env.DOC_DO.idFromName(pageId));
}
