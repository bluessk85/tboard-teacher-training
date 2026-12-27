import { ID_RE, type OfficeFormat } from "@shared/officeBridge";

const ROOT = "/api/admin/office-ai";
export type OfficeSession = { id: string; secret: string; expires: number; format: OfficeFormat; discoverable: boolean; label: string };

async function post(path: string, body: object, signal?: AbortSignal, keepalive = false): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST", credentials: "same-origin", redirect: "error", cache: "no-store", signal, keepalive,
    headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw Error("AI 연결이 만료되었거나 사용할 수 없습니다.");
  return response.json();
}

export async function openOfficeConnection(format: OfficeFormat, discoverable = true): Promise<OfficeSession> {
  const s = await post(`${ROOT}/start`, { format, discoverable }) as Partial<OfficeSession> | null;
  if (!s || (s.format ?? "hwp") !== format || typeof s.id !== "string" || !ID_RE.test(s.id) ||
    typeof s.secret !== "string" || !ID_RE.test(s.secret) || typeof s.expires !== "number" ||
    !Number.isSafeInteger(s.expires) || s.expires <= Date.now() ||
    (discoverable && (s.discoverable !== true || typeof s.label !== "string"))) {
    throw Error("편집기 AI 연결을 확인하지 못했습니다.");
  }
  return { id: s.id, secret: s.secret, expires: s.expires, format, discoverable, label: s.label ?? "" };
}

type BrowserAction = "poll" | "claim" | "reject" | "finish";
export function officeConnectionCall<T>(s: OfficeSession, action: BrowserAction, body: object = {}, signal?: AbortSignal) {
  return post(`${ROOT}/${s.id}/${action}`, { ...body, format: s.format, secret: s.secret, discoverable: s.discoverable }, signal) as Promise<T>;
}

export function stopOfficeConnection(s: OfficeSession) {
  void post(`${ROOT}/${s.id}/stop`, { format: s.format, secret: s.secret, discoverable: s.discoverable }, undefined, true).catch(() => {});
}
