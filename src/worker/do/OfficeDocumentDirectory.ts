import { ID_RE, OFFICE_DISCOVERY_LEASE, OFFICE_DISCOVERY_TTL, OFFICE_FORMATS, type OfficeFormat, type OpenOfficeDocument } from "@shared/officeBridge";
import { OfficeBridgeState } from "./OfficeBridgeState";

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const browserActions = new Set(["poll", "claim", "reject", "finish", "stop"]);
const labels: Record<OfficeFormat, string> = { hwp: "한글 문서", docx: "Word 문서", xlsx: "XLSX 문서", pptx: "PPTX 문서", markdown: "마크다운 문서", mindmap: "마인드맵 문서", pdf: "PDF 문서", whiteboard: "화이트보드" };
const MAX_OPEN = 8;

type Entry = { format: OfficeFormat; slot: number; state: OfficeBridgeState; visible: boolean; document: OpenOfficeDocument };

/**
 * Single-owner installation scope, isolated from the board/document DOs by name.
 * Control plane only, no DO storage or user-supplied labels. Resolve and submit
 * synchronously after reading the request so a second registration can't retarget it.
 */
export class OfficeDocumentDirectory {
  private entries = new Map<string, Entry>();

  async fetch(request: Request) {
    if (request.method !== "POST") return reply({ error: "Not found" }, 404);
    const action = new URL(request.url).pathname.split("/").at(-1) ?? "";
    let body: Record<string, unknown>;
    try {
      const raw = await request.text();
      if (raw.length > 100_000) return reply({ error: "Too large" }, 413);
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) throw Error();
      body = value as Record<string, unknown>;
    } catch { return reply({ error: "Invalid JSON" }, 400); }
    return this.dispatch(action, body, Date.now());
  }

  dispatch(action: string, body: Record<string, unknown>, now: number): Response {
    for (const [handle, entry] of this.entries) if (!entry.state.isLive(now)) this.entries.delete(handle);
    if (action === "list") return reply({ documents: [...this.entries.values()].filter((entry) => entry.visible).map(({ document }) => document) });
    const format = OFFICE_FORMATS.find((f) => f === body.format);
    if (!format) return reply({ error: "Invalid office format" }, 400);

    if (action === "start") {
      if (this.entries.size >= MAX_OPEN) return reply({ error: "연결 가능한 문서는 최대 8개입니다." }, 429);
      const handle = body.handle;
      if (typeof handle !== "string" || !ID_RE.test(handle) || this.entries.has(handle)) return reply({ error: "Invalid handle" }, 400);
      const slot = Array.from({ length: MAX_OPEN }, (_, i) => i + 1).find((n) => ![...this.entries.values()].some((e) => e.slot === n))!;
      const state = new OfficeBridgeState({ ttl: OFFICE_DISCOVERY_TTL, lease: OFFICE_DISCOVERY_LEASE });
      const start = state.dispatch("start", { format, secret: body.secret }, now);
      if (!start.ok) return start;
      const document = { document_handle: handle, format, label: labels[format] + " " + slot, expires_at: now + OFFICE_DISCOVERY_TTL };
      this.entries.set(handle, { format, slot, state, visible: false, document });
      return reply(document, 201);
    }

    if (!browserActions.has(action) && action !== "submit" && action !== "result") return reply({ error: "Not found" }, 404);
    let entry: Entry | undefined;
    if (body.handle === undefined && action === "submit") {
      const visible = [...this.entries.values()].filter((entry) => entry.visible);
      if (visible.length === 0) return reply({ error: "승인된 열린 문서가 없습니다. 편집기에서 AI 연결을 켜세요." }, 409);
      if (visible.length > 1) return reply({ error: "여러 문서가 연결되어 있습니다. office_list_open_documents에서 document_handle을 선택하세요." }, 409);
      entry = visible[0];
    } else if (typeof body.handle === "string") {
      entry = this.entries.get(body.handle);
    }
    if (!entry || (!entry.visible && !browserActions.has(action))) return reply({ error: "문서 연결이 없거나 만료되었습니다.", code: "office_document_not_open" }, 404);
    if (entry.format !== format) return reply({ error: "선택한 문서와 편집기 형식이 다릅니다." }, 403);
    const result = entry.state.dispatch(action, body, now);
    if (action === "poll" && result.ok) entry.visible = true;
    if (action === "stop" && result.ok) this.entries.delete(entry.document.document_handle);
    if (action === "submit" && result.ok) result.headers.set("X-Office-Document-Handle", entry.document.document_handle);
    return result;
  }
}
