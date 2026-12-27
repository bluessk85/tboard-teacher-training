/**
 * Parse untrusted canvas API bodies into typed domain values.
 */

import type {
  CanvasObjectContent,
  CanvasObjectStyle,
  CanvasObjectType,
  CanvasShapeKind,
} from "./types";

const CANVAS_TYPES = new Set<CanvasObjectType>([
  "text",
  "sticky",
  "shape",
  "connector",
  "stroke",
]);

const SHAPE_KINDS = new Set<CanvasShapeKind>(["rect", "ellipse", "arrow"]);

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseCanvasObjectType(raw: unknown): ParseResult<CanvasObjectType> {
  if (typeof raw !== "string" || !CANVAS_TYPES.has(raw as CanvasObjectType)) {
    return {
      ok: false,
      error: "type must be one of: text, sticky, shape, connector, stroke",
    };
  }
  return { ok: true, value: raw as CanvasObjectType };
}

export function parseCanvasObjectStyle(
  raw: unknown,
): ParseResult<CanvasObjectStyle | undefined> {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "style must be an object" };
  }
  const o = raw as Record<string, unknown>;
  const style: CanvasObjectStyle = {};
  if (typeof o.fill === "string") style.fill = o.fill;
  if (typeof o.stroke === "string") style.stroke = o.stroke;
  if (typeof o.strokeWidth === "number" && Number.isFinite(o.strokeWidth)) {
    style.strokeWidth = o.strokeWidth;
  }
  if (typeof o.fontSize === "number" && Number.isFinite(o.fontSize)) {
    style.fontSize = o.fontSize;
  }
  if (typeof o.fontWeight === "number" && Number.isFinite(o.fontWeight)) {
    style.fontWeight = o.fontWeight;
  }
  if (typeof o.color === "string") style.color = o.color;
  if (typeof o.rotation === "number" && Number.isFinite(o.rotation)) {
    style.rotation = o.rotation;
  }
  return { ok: true, value: style };
}

function parsePoints(raw: unknown): number[][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: number[][] = [];
  for (const pt of raw) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const x = Number(pt[0]);
    const y = Number(pt[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push([x, y]);
  }
  return out.length ? out : undefined;
}

export function parseCanvasObjectContent(
  raw: unknown,
): ParseResult<CanvasObjectContent | undefined> {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "content must be an object" };
  }
  const o = raw as Record<string, unknown>;
  const content: CanvasObjectContent = {};
  if (typeof o.text === "string") content.text = o.text;
  if (typeof o.shape === "string" && SHAPE_KINDS.has(o.shape as CanvasShapeKind)) {
    content.shape = o.shape as CanvasShapeKind;
  }
  const points = parsePoints(o.points);
  if (points) content.points = points;
  if (typeof o.fromId === "string") content.fromId = o.fromId;
  if (typeof o.toId === "string") content.toId = o.toId;
  return { ok: true, value: content };
}

/** Full create payload piece: type required, style/content optional. */
export function parseCanvasCreateInput(body: {
  type?: unknown;
  style?: unknown;
  content?: unknown;
}): ParseResult<{
  type: CanvasObjectType;
  style?: CanvasObjectStyle;
  content?: CanvasObjectContent;
}> {
  const type = parseCanvasObjectType(body.type);
  if (!type.ok) return type;
  const style = parseCanvasObjectStyle(body.style);
  if (!style.ok) return style;
  const content = parseCanvasObjectContent(body.content);
  if (!content.ok) return content;
  return {
    ok: true,
    value: {
      type: type.value,
      style: style.value,
      content: content.value,
    },
  };
}
