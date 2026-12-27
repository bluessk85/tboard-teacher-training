import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { CanvasObject, BoardPage, Connection, Post } from "@shared/types";
import {
  centerTemplateObjects,
  templateObjectBoxes,
  templatePayload,
  type SandboxTemplate,
} from "@shared/sandbox-templates";
import type { SandboxLayoutProps } from "./layoutProps";
import { PostFab } from "../PostFab";
import { SandboxTemplatePicker } from "../SandboxTemplatePicker";
import { canManagePost } from "../../lib/postPerms";
import { api } from "../../lib/api";
import { useCanvasViewport } from "../../hooks/useCanvasViewport";
import { useConfirm } from "../../lib/confirm";
import { densestCluster } from "@shared/canvasCluster";

type Tool = "select" | "text" | "sticky" | "shape" | "pen" | "eraser";
type ShapeKind = "rect" | "ellipse" | "arrow";
type DragMode =
  | { kind: "pan"; sx: number; sy: number; ox: number; oy: number }
  | { kind: "marquee"; x1: number; y1: number; x2: number; y2: number; shift: boolean }
  | {
      kind: "move-object";
      id: string;
      ox: number;
      oy: number;
      ow: number;
      oh: number;
      oz: number;
      sx: number;
      sy: number;
      armed?: boolean;
    }
  | {
      kind: "move-post";
      id: string;
      ox: number;
      oy: number;
      ow: number;
      oh: number;
      oz: number;
      sx: number;
      sy: number;
      armed?: boolean;
    }
  | { kind: "resize-object"; id: string; ow: number; oh: number; ox: number; oy: number; oz: number; sx: number; sy: number }
  | { kind: "resize-post"; id: string; ow: number; oh: number; ox: number; oy: number; oz: number; sx: number; sy: number }
  | {
      kind: "rotate-object";
      id: string;
      cx: number;
      cy: number;
      startPointerDeg: number;
      startRot: number;
    }
  | { kind: "pen"; points: number[][] }
  /** Stroke-through eraser: drag and erase anything the brush hits. */
  | { kind: "erase"; erased: Set<string> };

const DRAG_THRESHOLD_PX = 4;

const PALETTE_TOOLS: { id: Tool; icon: string; label: string; shortcut: string }[] = [
  { id: "select", icon: "↖", label: "선택", shortcut: "V" },
  { id: "sticky", icon: "▤", label: "스티키", shortcut: "N" },
  { id: "text", icon: "T", label: "텍스트", shortcut: "T" },
  { id: "shape", icon: "□", label: "도형", shortcut: "S" },
  { id: "pen", icon: "✎", label: "펜", shortcut: "P" },
  { id: "eraser", icon: "⌫", label: "지우개", shortcut: "E" },
];

const SHAPE_KINDS: { id: ShapeKind; icon: string; label: string }[] = [
  { id: "rect", icon: "▭", label: "사각형" },
  { id: "ellipse", icon: "◯", label: "타원" },
  { id: "arrow", icon: "→", label: "화살표" },
];

const DRAW_COLORS = ["#0f766e", "#1c1917", "#c2410c", "#2563eb", "#c27803", "#fff8e7"] as const;
const STICKY_COLORS = ["#fff8e7", "#e0f2fe", "#fce7f3", "#dcfce7", "#fef3c7", "#f3e8ff"] as const;
const PEN_WIDTHS = [
  { id: 2, label: "얇게" },
  { id: 3.5, label: "보통" },
  { id: 6, label: "굵게" },
] as const;
const ERASER_SIZES = [
  { id: 16, label: "작게" },
  { id: 28, label: "보통" },
  { id: 48, label: "크게" },
] as const;
const TEXT_SIZES = [
  { id: 14, label: "S" },
  { id: 18, label: "M" },
  { id: 26, label: "L" },
] as const;
const GRID = 24;
const WORLD_W = 2400;
const WORLD_H = 1600;

function normDeg(d: number): number {
  let x = d % 360;
  if (x < 0) x += 360;
  return Math.round(x * 10) / 10;
}

function pointerDeg(wx: number, wy: number, cx: number, cy: number): number {
  return (Math.atan2(wy - cy, wx - cx) * 180) / Math.PI;
}

type Box = { x: number; y: number; w: number; h: number; z?: number };

type SandboxProps = SandboxLayoutProps;

const MIN_W = 48;
const MIN_H = 36;
const POST_W = 280;
const POST_H = 180;
const POST_MIN_W = 160;
const POST_MIN_H = 100;

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function pointsToSvgPath(points: number[][]) {
  if (points.length < 2) return "";
  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p[0]} ${p[1]}`).join(" ");
}

function normalizeRect(x1: number, y1: number, x2: number, y2: number) {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

function rectsIntersect(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function strokeBounds(points: number[][]) {
  if (!points.length) return { x: 0, y: 0, w: 1, h: 1 };
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    w: Math.max(4, maxX - minX),
    h: Math.max(4, maxY - minY),
  };
}

function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-8) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** True if world point is within `radius` of the polyline. */
function pointNearPolyline(px: number, py: number, points: number[][], radius: number): boolean {
  if (!points.length) return false;
  if (points.length === 1) {
    return Math.hypot(px - points[0][0], py - points[0][1]) <= radius;
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (distPointToSegment(px, py, a[0], a[1], b[0], b[1]) <= radius) return true;
  }
  return false;
}

function pointInRect(
  px: number,
  py: number,
  box: { x: number; y: number; w: number; h: number },
  pad = 0,
): boolean {
  return (
    px >= box.x - pad &&
    px <= box.x + box.w + pad &&
    py >= box.y - pad &&
    py <= box.y + box.h + pad
  );
}

export function SandboxLayout({
  board,
  posts,
  searchQuery = "",
  connections,
  pages,
  canvasObjects,
  canWrite,
  isOwner,
  onAdd,
  onDelete,
  onDuplicate,
  onMovePost,
  onCreatePage,
  onDeletePage,
  onRenamePage,
  onReorderPages,
  onCreateCanvasObject,
  onUpdateCanvasObject,
  onDeleteCanvasObject,
  onBatchCanvasObjects,
  renderPost,
}: SandboxProps) {
  const confirm = useConfirm();
  const [tool, setTool] = useState<Tool>("select");
  const [shapeKind, setShapeKind] = useState<ShapeKind>("rect");
  const [drawColor, setDrawColor] = useState<string>(DRAW_COLORS[0]);
  const [stickyColor, setStickyColor] = useState<string>(STICKY_COLORS[0]);
  const [penWidth, setPenWidth] = useState<number>(3.5);
  const [eraserRadius, setEraserRadius] = useState<number>(28);
  const [eraseCursor, setEraseCursor] = useState<{ x: number; y: number } | null>(null);
  const [textSize, setTextSize] = useState<number>(18);
  const [gridSnap, setGridSnap] = useState(false);
  const [activePageId, setActivePageId] = useState<string>("");
  const [selectedObjectIds, setSelectedObjectIds] = useState<string[]>([]);
  const [selectedPostIds, setSelectedPostIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(
    null,
  );
  const [templateDismissed, setTemplateDismissed] = useState<Record<string, boolean>>({});
  const [templateCatalogOpen, setTemplateCatalogOpen] = useState(false);
  const [editingObjectId, setEditingObjectId] = useState<string | null>(null);
  const [slideshow, setSlideshow] = useState(false);
  const [slideshowIndex, setSlideshowIndex] = useState(0);
  const [localObj, setLocalObj] = useState<
    Record<string, { x: number; y: number; w: number; h: number; z?: number }>
  >({});
  const [localPost, setLocalPost] = useState<
    Record<string, { x: number; y: number; w: number; h: number; z?: number }>
  >({});
  const [draftPen, setDraftPen] = useState<number[][] | null>(null);
  const [localRot, setLocalRot] = useState<Record<string, number>>({});
  const [pageTitleDraft, setPageTitleDraft] = useState("");
  const renameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localRotRef = useRef(localRot);
  localRotRef.current = localRot;

  const {
    zoom,
    pan,
    spaceDown,
    viewportRef,
    zoomRef,
    panRef,
    setZoom,
    setPan,
    screenToWorld,
    fitToWorldBoxes,
    centerOnWorld,
    clampZoom,
  } = useCanvasViewport();

  const dragRef = useRef<DragMode | null>(null);
  const localObjRef = useRef(localObj);
  const localPostRef = useRef(localPost);
  localObjRef.current = localObj;
  localPostRef.current = localPost;
  const groupMoveRef = useRef<{
    objectIds: string[];
    postIds: string[];
    objStart: Record<string, Box>;
    postStart: Record<string, Box>;
  } | null>(null);

  function seedLocalObj(id: string, box: Box) {
    localObjRef.current = { ...localObjRef.current, [id]: box };
    setLocalObj((prev) => ({ ...prev, [id]: box }));
  }
  function seedLocalPost(id: string, box: Box) {
    localPostRef.current = { ...localPostRef.current, [id]: box };
    setLocalPost((prev) => ({ ...prev, [id]: box }));
  }

  const sortedPages = useMemo(
    () => [...pages].sort((a, b) => a.position - b.position),
    [pages],
  );

  useEffect(() => {
    if (!sortedPages.length) return;
    if (!activePageId || !sortedPages.some((p) => p.id === activePageId)) {
      setActivePageId(sortedPages[0].id);
    }
  }, [sortedPages, activePageId]);

  useEffect(() => {
    const title = sortedPages.find((p) => p.id === activePageId)?.title || "";
    setPageTitleDraft(title);
  }, [activePageId, sortedPages]);

  // Clear local drag overrides after server props match (avoids stuck ghost positions)
  useEffect(() => {
    setLocalObj((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of Object.keys(next)) {
        const obj = canvasObjects.find((o) => o.id === id);
        if (!obj) {
          delete next[id];
          changed = true;
          continue;
        }
        const loc = next[id];
        if (
          loc.x === obj.x &&
          loc.y === obj.y &&
          (loc.w ?? null) === (obj.w ?? loc.w) &&
          (loc.h ?? null) === (obj.h ?? loc.h) &&
          (loc.z ?? obj.z) === obj.z
        ) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setLocalPost((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of Object.keys(next)) {
        const post = posts.find((p) => p.id === id);
        if (!post) {
          delete next[id];
          changed = true;
          continue;
        }
        const loc = next[id];
        if (
          loc.x === (post.position.x ?? loc.x) &&
          loc.y === (post.position.y ?? loc.y) &&
          loc.w === (post.position.w ?? loc.w) &&
          loc.h === (post.position.h ?? loc.h) &&
          (loc.z ?? post.position.z ?? 0) === (post.position.z ?? 0)
        ) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [canvasObjects, posts]);

  const pageObjects = useMemo(
    () => canvasObjects.filter((o) => o.pageId === activePageId),
    [canvasObjects, activePageId],
  );

  const pagePosts = useMemo(() => {
    const defaultPageId = sortedPages[0]?.id;
    return posts.filter((p) => {
      const pid = p.position.pageId ?? defaultPageId;
      return pid === activePageId;
    });
  }, [posts, activePageId, sortedPages]);

  const pageEmpty = pagePosts.length === 0 && pageObjects.length === 0;
  // Search/filter misses keep the canvas chrome; only a genuinely empty page
  // gets onboarding and automatic centering.
  const showEmptyOnboarding = pageEmpty && !searchQuery.trim();
  const showTemplateStrip = Boolean(
    canWrite && !slideshow && showEmptyOnboarding && activePageId && !templateDismissed[activePageId],
  );
  const showTemplateCompact = Boolean(
    canWrite && !slideshow && showEmptyOnboarding && activePageId && templateDismissed[activePageId],
  );

  useEffect(() => {
    if (searchQuery.trim()) setTemplateCatalogOpen(false);
  }, [searchQuery]);

  const applyTemplate = useCallback(
    (tpl: SandboxTemplate) => {
      if (!activePageId) return;
      const placed = centerTemplateObjects(tpl.objects, WORLD_W / 2, WORLD_H / 2);
      void onBatchCanvasObjects(activePageId, templatePayload(placed));
      fitToWorldBoxes(templateObjectBoxes(placed));
      setTemplateDismissed((prev) => ({ ...prev, [activePageId]: true }));
      setTemplateCatalogOpen(false);
    },
    [activePageId, fitToWorldBoxes, onBatchCanvasObjects],
  );

  useLayoutEffect(() => {
    if (!showEmptyOnboarding || !activePageId || slideshow) return;
    const id = requestAnimationFrame(() => {
      centerOnWorld(WORLD_W / 2, WORLD_H / 2, 1);
    });
    return () => cancelAnimationFrame(id);
  }, [activePageId, showEmptyOnboarding, slideshow, centerOnWorld]);

  useEffect(() => {
    if (!showTemplateStrip && !templateCatalogOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (templateCatalogOpen) {
        setTemplateCatalogOpen(false);
        return;
      }
      if (activePageId) setTemplateDismissed((prev) => ({ ...prev, [activePageId]: true }));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showTemplateStrip, templateCatalogOpen, activePageId]);

  const objPos = useCallback(
    (obj: CanvasObject) => {
      const local = localObj[obj.id];
      return {
        x: local?.x ?? obj.x,
        y: local?.y ?? obj.y,
        w: local?.w ?? obj.w ?? MIN_W,
        h: local?.h ?? obj.h ?? MIN_H,
        z: local?.z ?? obj.z,
      };
    },
    [localObj],
  );

  /** Erase canvas objects under the brush (stroke-through, not click-only). */
  const eraseAt = useCallback(
    (wx: number, wy: number, erased: Set<string>) => {
      if (!canWrite) return;
      const radius = eraserRadius;
      const hitIds: string[] = [];
      for (const obj of pageObjects) {
        if (erased.has(obj.id)) continue;
        if (obj.type === "stroke") {
          const pts = obj.content.points || [];
          const pad = radius + (obj.style.strokeWidth || 2.5);
          const box = strokeBounds(pts);
          // Cheap reject before segment walk
          if (!pointInRect(wx, wy, box, pad)) continue;
          if (pointNearPolyline(wx, wy, pts, pad)) hitIds.push(obj.id);
          continue;
        }
        if (obj.type === "connector") continue;
        const p = objPos(obj);
        if (pointInRect(wx, wy, p, radius * 0.35)) hitIds.push(obj.id);
      }
      if (!hitIds.length) return;
      for (const id of hitIds) erased.add(id);
      setSelectedObjectIds((prev) => prev.filter((id) => !erased.has(id)));
      void Promise.all(hitIds.map((id) => onDeleteCanvasObject(id)));
    },
    [canWrite, eraserRadius, pageObjects, objPos, onDeleteCanvasObject],
  );

  const postPos = useCallback(
    (post: Post, index: number) => {
      const local = localPost[post.id];
      return {
        x: local?.x ?? post.position.x ?? 80 + (index % 3) * 300,
        y: local?.y ?? post.position.y ?? 80 + Math.floor(index / 3) * 220,
        w: local?.w ?? post.position.w ?? POST_W,
        h: local?.h ?? post.position.h ?? POST_H,
        z: local?.z ?? post.position.z ?? 0,
      };
    },
    [localPost],
  );

  function objRotation(obj: CanvasObject): number {
    return localRot[obj.id] ?? obj.style.rotation ?? 0;
  }

  function snap(n: number): number {
    if (!gridSnap) return n;
    return Math.round(n / GRID) * GRID;
  }

  async function recolorSelection(color: string) {
    if (!canWrite || !selectedObjectIds.length) return;
    await Promise.all(
      selectedObjectIds.map(async (id) => {
        const obj = pageObjects.find((o) => o.id === id);
        if (!obj) return;
        if (obj.type === "shape") {
          const fill = color === "#fff8e7" ? "rgba(255,248,231,0.92)" : `${color}22`;
          await onUpdateCanvasObject(id, { style: { ...obj.style, stroke: color, fill } });
        } else if (obj.type === "sticky") {
          await onUpdateCanvasObject(id, { style: { ...obj.style, fill: color } });
        } else if (obj.type === "text") {
          await onUpdateCanvasObject(id, {
            style: { ...obj.style, color: color === "#fff8e7" ? "#1c1917" : color },
          });
        } else if (obj.type === "stroke") {
          await onUpdateCanvasObject(id, { style: { ...obj.style, stroke: color, color } });
        }
      }),
    );
  }

  async function duplicateSelection() {
    if (!canWrite) return;
    const createdObjIds: string[] = [];
    if (activePageId) {
      for (const id of selectedObjectIds) {
        const obj = pageObjects.find((o) => o.id === id);
        if (!obj || obj.type === "connector") continue;
        const p = objPos(obj);
        const created = await onCreateCanvasObject({
          pageId: activePageId,
          type: obj.type,
          x: snap(p.x + GRID),
          y: snap(p.y + GRID),
          w: p.w,
          h: p.h,
          style: { ...obj.style },
          content: { ...obj.content },
        });
        if (created?.id) createdObjIds.push(created.id);
      }
    }
    if (onDuplicate) {
      for (const id of selectedPostIds) {
        const post = posts.find((p) => p.id === id);
        if (post && canManagePost(post, { isOwner, canWrite })) {
          await onDuplicate(post);
        }
      }
    }
    if (createdObjIds.length) {
      setSelectedObjectIds(createdObjIds);
      setSelectedPostIds([]);
    }
  }

  const worldW = WORLD_W;
  const worldH = WORLD_H;

  function nextZ() {
    const vals = [
      ...pageObjects.map((o) => objPos(o).z),
      ...pagePosts.map((p, i) => postPos(p, i).z),
      0,
    ];
    return Math.max(...vals) + 1;
  }

  const selectionCount = selectedObjectIds.length + selectedPostIds.length;

  const collectMarqueeHits = useCallback(
    (rect: { x: number; y: number; w: number; h: number }) => {
      const objIds: string[] = [];
      for (const obj of pageObjects) {
        if (obj.type === "connector") {
          const from = pageObjects.find((o) => o.id === obj.content.fromId);
          const to = pageObjects.find((o) => o.id === obj.content.toId);
          if (!from || !to) continue;
          const a = objPos(from);
          const b = objPos(to);
          const box = normalizeRect(a.x, a.y, b.x + b.w, b.y + b.h);
          if (rectsIntersect(rect, box)) objIds.push(obj.id);
          continue;
        }
        if (obj.type === "stroke") {
          if (rectsIntersect(rect, strokeBounds(obj.content.points || []))) objIds.push(obj.id);
          continue;
        }
        const p = objPos(obj);
        if (rectsIntersect(rect, p)) objIds.push(obj.id);
      }
      const postIds: string[] = [];
      pagePosts.forEach((post, index) => {
        const p = postPos(post, index);
        if (rectsIntersect(rect, p)) postIds.push(post.id);
      });
      return { objIds, postIds };
    },
    [pageObjects, pagePosts, objPos, postPos],
  );

  async function deleteSelection() {
    if (!canWrite) return;
    if (!selectedObjectIds.length && !selectedPostIds.length) return;
    const ok = await confirm({
      title: "선택 삭제",
      message: "선택한 항목을 삭제할까요?",
      confirmLabel: "삭제",
      danger: true,
    });
    if (!ok) return;
    const objSet = new Set(selectedObjectIds);
    for (const obj of pageObjects) {
      if (obj.type === "connector" && (objSet.has(obj.content.fromId || "") || objSet.has(obj.content.toId || ""))) {
        objSet.add(obj.id);
      }
    }
    await Promise.all([...objSet].map((id) => onDeleteCanvasObject(id)));
    await Promise.all(
      selectedPostIds.map((id) => {
        const post = posts.find((p) => p.id === id);
        if (post && canManagePost(post, { isOwner, canWrite })) return api.deletePost(post.id);
        return Promise.resolve();
      }),
    );
    setSelectedObjectIds([]);
    setSelectedPostIds([]);
  }

  async function moveSelectionLayer(to: "front" | "back") {
    if (!canWrite || selectionCount === 0) return;
    const objIds = [...selectedObjectIds];
    const postIds = [...selectedPostIds];
    let z: number;
    if (to === "front") {
      z = nextZ();
    } else {
      const zs = [
        ...pageObjects.map((o) => objPos(o).z),
        ...pagePosts.map((p, i) => postPos(p, i).z),
      ];
      z = Math.min(0, ...zs) - objIds.length - postIds.length;
    }
    for (const id of objIds) {
      const obj = pageObjects.find((o) => o.id === id);
      if (!obj) continue;
      const p = objPos(obj);
      const next = { ...p, z };
      setLocalObj((prev) => ({ ...prev, [id]: next }));
      await onUpdateCanvasObject(id, { z });
      z += 1;
    }
    for (const id of postIds) {
      const post = pagePosts.find((p) => p.id === id);
      if (!post || !onMovePost) continue;
      const index = pagePosts.indexOf(post);
      const p = postPos(post, index);
      const next = { ...p, z };
      setLocalPost((prev) => ({ ...prev, [id]: next }));
      await onMovePost(post, {
        position: {
          ...post.position,
          pageId: activePageId,
          x: p.x,
          y: p.y,
          w: p.w,
          h: p.h,
          z,
        },
      });
      z += 1;
    }
  }

  function setupGroupMove(objectIds: string[], postIds: string[]) {
    const objStart: Record<string, Box> = {};
    for (const id of objectIds) {
      const obj = pageObjects.find((o) => o.id === id);
      if (!obj) continue;
      const p = objPos(obj);
      objStart[id] = { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z };
      seedLocalObj(id, objStart[id]);
    }
    const postStart: Record<string, Box> = {};
    pagePosts.forEach((post, index) => {
      if (!postIds.includes(post.id)) return;
      const p = postPos(post, index);
      postStart[post.id] = { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z };
      seedLocalPost(post.id, postStart[post.id]);
    });
    groupMoveRef.current = { objectIds, postIds, objStart, postStart };
  }

  /** Shared keyboard/double-click path into the existing contentEditable editor. */
  function focusObjectEditor(objectId: string, item: HTMLElement, selectAll: boolean) {
    if (!canWrite || tool !== "select") return;
    setSelectedPostIds([]);
    setSelectedObjectIds([objectId]);
    setEditingObjectId(objectId);
    requestAnimationFrame(() => {
      const editor = item.querySelector<HTMLElement>("[data-sandbox-editor]");
      if (!editor) return;
      editor.focus();
      if (!selectAll) return;
      const range = document.createRange();
      range.selectNodeContents(editor);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
  }

  async function placeAt(worldX: number, worldY: number) {
    if (!canWrite || !activePageId) return;
    const x = snap(worldX);
    const y = snap(worldY);
    if (tool === "text") {
      const created = await onCreateCanvasObject({
        pageId: activePageId,
        type: "text",
        x,
        y,
        w: 220,
        h: Math.max(40, textSize + 24),
        content: { text: "텍스트" },
        style: {
          fontSize: textSize,
          color: drawColor === "#fff8e7" ? "#1c1917" : drawColor,
        },
      });
      setTool("select");
      if (created?.id) setEditingObjectId(created.id);
      return;
    }
    if (tool === "sticky") {
      const created = await onCreateCanvasObject({
        pageId: activePageId,
        type: "sticky",
        x,
        y,
        w: 180,
        h: 140,
        content: { text: "메모" },
        style: { fill: stickyColor },
      });
      setTool("select");
      if (created?.id) setEditingObjectId(created.id);
      return;
    }
    if (tool === "shape") {
      const fill =
        drawColor === "#fff8e7" ? "rgba(255,248,231,0.92)" : `${drawColor}22`;
      const created = await onCreateCanvasObject({
        pageId: activePageId,
        type: "shape",
        x,
        y,
        w: 200,
        h: shapeKind === "arrow" ? 80 : 140,
        content: { shape: shapeKind, text: "" },
        style: { fill, stroke: drawColor, strokeWidth: 2 },
      });
      setTool("select");
      if (created?.id) setEditingObjectId(created.id);
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement).closest("input, textarea, [contenteditable]");
      if (e.key === "Delete" || e.key === "Backspace") {
        if (typing) return;
        if (selectionCount > 0 && canWrite) {
          e.preventDefault();
          void deleteSelection();
        }
      }
      if (e.key === "Escape") {
        if (slideshow) setSlideshow(false);
        setEditingObjectId(null);
        setSelectedObjectIds([]);
        setSelectedPostIds([]);
        setTool("select");
      }
      if (slideshow && e.key === "ArrowRight") setSlideshowIndex((i) => Math.min(sortedPages.length - 1, i + 1));
      if (slideshow && e.key === "ArrowLeft") setSlideshowIndex((i) => Math.max(0, i - 1));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d" && canWrite) {
        if (typing) return;
        e.preventDefault();
        void duplicateSelection();
        return;
      }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && canWrite) {
        const k = e.key.toLowerCase();
        if (k === "v") setTool("select");
        if (k === "n") setTool("sticky");
        if (k === "t") setTool("text");
        if (k === "s") setTool("shape");
        if (k === "p") setTool("pen");
        if (k === "e") setTool("eraser");
        if (k === "g") setGridSnap((v) => !v);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectionCount, canWrite, slideshow, sortedPages.length, selectedObjectIds, pageObjects, activePageId]);

  useEffect(() => {
    function onMove(e: PointerEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.kind === "pan") {
        setPan({
          x: drag.ox + (e.clientX - drag.sx),
          y: drag.oy + (e.clientY - drag.sy),
        });
        return;
      }
      if (drag.kind === "marquee") {
        drag.x2 = screenToWorld(e.clientX, e.clientY).x;
        drag.y2 = screenToWorld(e.clientX, e.clientY).y;
        setMarquee({ x1: drag.x1, y1: drag.y1, x2: drag.x2, y2: drag.y2 });
        return;
      }
      const scale = zoomRef.current;
      if (drag.kind === "move-object" || drag.kind === "move-post") {
        const rawDx = e.clientX - drag.sx;
        const rawDy = e.clientY - drag.sy;
        if (!drag.armed) {
          if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) return;
          drag.armed = true;
        }
        const dx = rawDx / scale;
        const dy = rawDy / scale;
        const group = groupMoveRef.current;
        const isGroup = group && group.objectIds.length + group.postIds.length > 1;
        if (isGroup && group) {
          const nextObj = { ...localObjRef.current };
          for (const id of group.objectIds) {
            const start = group.objStart[id];
            if (!start) continue;
            nextObj[id] = {
              x: start.x + dx,
              y: start.y + dy,
              w: start.w,
              h: start.h,
              z: start.z,
            };
          }
          localObjRef.current = nextObj;
          setLocalObj(nextObj);
          const nextPost = { ...localPostRef.current };
          for (const id of group.postIds) {
            const start = group.postStart[id];
            if (!start) continue;
            nextPost[id] = {
              x: start.x + dx,
              y: start.y + dy,
              w: start.w,
              h: start.h,
              z: start.z,
            };
          }
          localPostRef.current = nextPost;
          setLocalPost(nextPost);
        } else if (drag.kind === "move-object") {
          const box = {
            x: drag.ox + dx,
            y: drag.oy + dy,
            w: drag.ow,
            h: drag.oh,
            z: drag.oz,
          };
          localObjRef.current = { ...localObjRef.current, [drag.id]: box };
          setLocalObj((prev) => ({ ...prev, [drag.id]: box }));
        } else {
          const box = {
            x: drag.ox + dx,
            y: drag.oy + dy,
            w: drag.ow,
            h: drag.oh,
            z: drag.oz,
          };
          localPostRef.current = { ...localPostRef.current, [drag.id]: box };
          setLocalPost((prev) => ({ ...prev, [drag.id]: box }));
        }
        return;
      }
      if (drag.kind === "resize-object") {
        const box = {
          x: drag.ox,
          y: drag.oy,
          w: Math.max(MIN_W, drag.ow + (e.clientX - drag.sx) / scale),
          h: Math.max(MIN_H, drag.oh + (e.clientY - drag.sy) / scale),
          z: drag.oz,
        };
        localObjRef.current = { ...localObjRef.current, [drag.id]: box };
        setLocalObj((prev) => ({ ...prev, [drag.id]: box }));
        return;
      }
      if (drag.kind === "resize-post") {
        const box = {
          x: drag.ox,
          y: drag.oy,
          w: Math.max(POST_MIN_W, drag.ow + (e.clientX - drag.sx) / scale),
          h: Math.max(POST_MIN_H, drag.oh + (e.clientY - drag.sy) / scale),
          z: drag.oz,
        };
        localPostRef.current = { ...localPostRef.current, [drag.id]: box };
        setLocalPost((prev) => ({ ...prev, [drag.id]: box }));
        return;
      }
      if (drag.kind === "rotate-object") {
        const pt = screenToWorld(e.clientX, e.clientY);
        const deg = pointerDeg(pt.x, pt.y, drag.cx, drag.cy);
        const next = normDeg(drag.startRot + (deg - drag.startPointerDeg));
        localRotRef.current = { ...localRotRef.current, [drag.id]: next };
        setLocalRot((prev) => ({ ...prev, [drag.id]: next }));
        return;
      }
      if (drag.kind === "pen") {
        const pt = screenToWorld(e.clientX, e.clientY);
        drag.points.push([pt.x, pt.y]);
        setDraftPen([...drag.points]);
        return;
      }
      if (drag.kind === "erase") {
        const pt = screenToWorld(e.clientX, e.clientY);
        setEraseCursor(pt);
        eraseAt(pt.x, pt.y, drag.erased);
      }
    }

    async function onUp() {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      if (drag.kind === "erase") {
        setEraseCursor(null);
        return;
      }

      if (drag.kind === "marquee") {
        setMarquee(null);
        const rect = normalizeRect(drag.x1, drag.y1, drag.x2, drag.y2);
        if (rect.w >= 4 || rect.h >= 4) {
          const { objIds, postIds } = collectMarqueeHits(rect);
          if (drag.shift) {
            setSelectedObjectIds((prev) => [...new Set([...prev, ...objIds])]);
            setSelectedPostIds((prev) => [...new Set([...prev, ...postIds])]);
          } else {
            setSelectedObjectIds(objIds);
            setSelectedPostIds(postIds);
          }
        } else if (!drag.shift) {
          setSelectedObjectIds([]);
          setSelectedPostIds([]);
        }
        return;
      }

      const group = groupMoveRef.current;
      groupMoveRef.current = null;

      const objSnap = localObjRef.current;
      const postSnap = localPostRef.current;

      async function persistObject(id: string, start?: Box) {
        const cur = objSnap[id];
        if (!cur) return;
        if (
          start &&
          Math.abs(cur.x - start.x) < 0.5 &&
          Math.abs(cur.y - start.y) < 0.5 &&
          Math.abs(cur.w - start.w) < 0.5 &&
          Math.abs(cur.h - start.h) < 0.5
        ) {
          setLocalObj((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          return;
        }
        try {
          await onUpdateCanvasObject(id, {
            x: snap(cur.x),
            y: snap(cur.y),
            w: cur.w,
            h: cur.h,
            z: cur.z,
          });
        } finally {
          setLocalObj((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          const { [id]: _, ...rest } = localObjRef.current;
          localObjRef.current = rest;
        }
      }
      async function persistPost(id: string, start?: Box) {
        const cur = postSnap[id];
        const post = posts.find((p) => p.id === id);
        if (!cur || !post || !onMovePost) return;
        if (
          start &&
          Math.abs(cur.x - start.x) < 0.5 &&
          Math.abs(cur.y - start.y) < 0.5 &&
          Math.abs(cur.w - start.w) < 0.5 &&
          Math.abs(cur.h - start.h) < 0.5
        ) {
          setLocalPost((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          return;
        }
        try {
          await onMovePost(post, {
            position: {
              ...post.position,
              pageId: activePageId,
              x: snap(cur.x),
              y: snap(cur.y),
              w: cur.w,
              h: cur.h,
              z: cur.z ?? post.position.z,
            },
          });
        } finally {
          setLocalPost((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          const { [id]: _, ...rest } = localPostRef.current;
          localPostRef.current = rest;
        }
      }

      if (
        (drag.kind === "move-object" || drag.kind === "move-post") &&
        !drag.armed
      ) {
        const dropObj = group?.objectIds || (drag.kind === "move-object" ? [drag.id] : []);
        const dropPost = group?.postIds || (drag.kind === "move-post" ? [drag.id] : []);
        if (dropObj.length) {
          setLocalObj((prev) => {
            const next = { ...prev };
            for (const id of dropObj) delete next[id];
            return next;
          });
          const nextRef = { ...localObjRef.current };
          for (const id of dropObj) delete nextRef[id];
          localObjRef.current = nextRef;
        }
        if (dropPost.length) {
          setLocalPost((prev) => {
            const next = { ...prev };
            for (const id of dropPost) delete next[id];
            return next;
          });
          const nextRef = { ...localPostRef.current };
          for (const id of dropPost) delete nextRef[id];
          localPostRef.current = nextRef;
        }
        return;
      }

      if (drag.kind === "move-object" || drag.kind === "resize-object") {
        const ids = group?.objectIds.length ? group.objectIds : [drag.id];
        const startBox =
          drag.kind === "move-object" || drag.kind === "resize-object"
            ? { x: drag.ox, y: drag.oy, w: drag.ow, h: drag.oh, z: drag.oz }
            : undefined;
        await Promise.all(
          ids.map((id) => persistObject(id, group?.objStart[id] || startBox)),
        );
      }
      if (drag.kind === "move-post" || drag.kind === "resize-post") {
        const ids = group?.postIds.length ? group.postIds : [drag.id];
        const startBox =
          drag.kind === "move-post" || drag.kind === "resize-post"
            ? { x: drag.ox, y: drag.oy, w: drag.ow, h: drag.oh, z: drag.oz }
            : undefined;
        await Promise.all(
          ids.map((id) => persistPost(id, group?.postStart[id] || startBox)),
        );
      }
      if (drag.kind === "move-object" && group?.postIds.length) {
        await Promise.all(group.postIds.map((id) => persistPost(id, group.postStart[id])));
      }
      if (drag.kind === "move-post" && group?.objectIds.length) {
        await Promise.all(group.objectIds.map((id) => persistObject(id, group.objStart[id])));
      }
      if (drag.kind === "rotate-object") {
        const rot = localRotRef.current[drag.id];
        const obj = pageObjects.find((o) => o.id === drag.id);
        if (obj && rot !== undefined) {
          try {
            await onUpdateCanvasObject(drag.id, {
              style: { ...obj.style, rotation: rot },
            });
          } finally {
            setLocalRot((prev) => {
              if (prev[drag.id] === undefined) return prev;
              const next = { ...prev };
              delete next[drag.id];
              return next;
            });
            const { [drag.id]: _, ...rest } = localRotRef.current;
            localRotRef.current = rest;
          }
        }
        return;
      }
      if (drag.kind === "pen" && drag.points.length > 1 && activePageId) {
        const box = strokeBounds(drag.points);
        try {
          await onCreateCanvasObject({
            pageId: activePageId,
            type: "stroke",
            x: box.x,
            y: box.y,
            w: box.w,
            h: box.h,
            content: { points: drag.points },
            style: {
              stroke: drawColor,
              strokeWidth: penWidth,
              color: drawColor,
            },
          });
        } finally {
          setDraftPen(null);
        }
      } else if (drag.kind === "pen") {
        setDraftPen(null);
      }
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [
    posts,
    pageObjects,
    onUpdateCanvasObject,
    onMovePost,
    activePageId,
    onCreateCanvasObject,
    collectMarqueeHits,
    setPan,
    screenToWorld,
    drawColor,
    penWidth,
    gridSnap,
    eraseAt,
  ]);

  function renderShape(obj: CanvasObject) {
    const p = objPos(obj);
    const kind = obj.content.shape || "rect";
    const stroke = obj.style.stroke || "#0f766e";
    const fill = obj.style.fill || "rgba(255,248,231,0.85)";
    if (kind === "ellipse") {
      return (
        <ellipse
          cx={p.w / 2}
          cy={p.h / 2}
          rx={p.w / 2}
          ry={p.h / 2}
          fill={fill}
          stroke={stroke}
          strokeWidth={obj.style.strokeWidth || 2}
        />
      );
    }
    if (kind === "arrow") {
      return (
        <polygon
          points={`0,${p.h / 2} ${p.w - 24},${p.h / 2} ${p.w - 24},${p.h * 0.2} ${p.w},${p.h / 2} ${p.w - 24},${p.h * 0.8} ${p.w - 24},${p.h / 2}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={obj.style.strokeWidth || 2}
        />
      );
    }
    return (
      <rect
        x={0}
        y={0}
        width={p.w}
        height={p.h}
        rx={12}
        fill={fill}
        stroke={stroke}
        strokeWidth={obj.style.strokeWidth || 2}
      />
    );
  }

  function postWire(from: Post, to: Post, fromIndex: number, toIndex: number) {
    const a = postPos(from, fromIndex);
    const b = postPos(to, toIndex);
    return (
      <line
        x1={a.x + a.w / 2}
        y1={a.y + 40}
        x2={b.x + b.w / 2}
        y2={b.y + 40}
        stroke="#0f766e"
        strokeWidth={2 / zoom}
        strokeOpacity={0.5}
      />
    );
  }

  function connectorLine(from: CanvasObject, to: CanvasObject) {
    const a = objPos(from);
    const b = objPos(to);
    return (
      <line
        x1={a.x + a.w / 2}
        y1={a.y + a.h / 2}
        x2={b.x + b.w / 2}
        y2={b.y + b.h / 2}
        stroke="#0f766e"
        strokeWidth={2 / zoom}
        strokeOpacity={0.55}
      />
    );
  }

  const slidePage = sortedPages[slideshowIndex];

  return (
    <div className={`sandbox-layout${slideshow ? " slideshow-on" : ""}`}>
      {!slideshow ? (
        <aside className="sandbox-pages" aria-label="페이지">
          {sortedPages.map((page, idx) => (
            <div key={page.id} className="sandbox-page-slot">
              <button
                type="button"
                className={`sandbox-page-thumb${page.id === activePageId ? " active" : ""}`}
                onClick={() => setActivePageId(page.id)}
                title={page.title}
              >
                {String(idx + 1).padStart(2, "0")}
              </button>
              {isOwner && onReorderPages && sortedPages.length > 1 ? (
                <div className="sandbox-page-order">
                  <button
                    type="button"
                    className="sandbox-page-move"
                    title="위로"
                    aria-label="페이지 위로"
                    disabled={idx === 0}
                    onClick={() => {
                      const ids = sortedPages.map((p) => p.id);
                      [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
                      void onReorderPages(ids);
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="sandbox-page-move"
                    title="아래로"
                    aria-label="페이지 아래로"
                    disabled={idx === sortedPages.length - 1}
                    onClick={() => {
                      const ids = sortedPages.map((p) => p.id);
                      [ids[idx], ids[idx + 1]] = [ids[idx + 1], ids[idx]];
                      void onReorderPages(ids);
                    }}
                  >
                    ↓
                  </button>
                </div>
              ) : null}
            </div>
          ))}
          {canWrite && onCreatePage ? (
            <button
              type="button"
              className="sandbox-page-add"
              aria-label="페이지 추가"
              onClick={() => {
                void (async () => {
                  const page = await onCreatePage();
                  if (page?.id) setActivePageId(page.id);
                })();
              }}
            >
              +
            </button>
          ) : null}
        </aside>
      ) : null}

      <div className="sandbox-main">
        {!slideshow ? (
          <div className="sandbox-topbar">
            <div className="sandbox-topbar-left">
              {isOwner && onRenamePage && activePageId ? (
                <input
                  className="sandbox-page-title"
                  value={pageTitleDraft}
                  onChange={(e) => {
                    const title = e.target.value;
                    setPageTitleDraft(title);
                    if (renameTimerRef.current) clearTimeout(renameTimerRef.current);
                    renameTimerRef.current = setTimeout(() => {
                      void onRenamePage(activePageId, title.trim() || "페이지");
                    }, 400);
                  }}
                  onBlur={() => {
                    if (renameTimerRef.current) clearTimeout(renameTimerRef.current);
                    void onRenamePage(activePageId, pageTitleDraft.trim() || "페이지");
                  }}
                />
              ) : (
                <strong>{pageTitleDraft || "Sandbox"}</strong>
              )}
            </div>
            <div className="sandbox-topbar-right">
              {canWrite && selectionCount > 0 ? (
                <span className="sandbox-selection-info">
                  {selectionCount}개 선택
                  <button
                    type="button"
                    className="btn secondary"
                    title="맨 앞으로"
                    aria-label="맨 앞으로"
                    onClick={() => void moveSelectionLayer("front")}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    title="맨 뒤로"
                    aria-label="맨 뒤로"
                    onClick={() => void moveSelectionLayer("back")}
                  >
                    ↓
                  </button>
                  <button type="button" className="btn secondary" onClick={() => void deleteSelection()}>
                    삭제
                  </button>
                </span>
              ) : null}
              <button type="button" className="btn secondary" onClick={() => setZoom((z) => clampZoom(z / 1.15))} title="축소">−</button>
              <button
                type="button"
                className="btn secondary"
                title="확대 리셋"
                onClick={() => {
                  centerOnWorld(WORLD_W / 2, WORLD_H / 2, 1);
                }}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button type="button" className="btn secondary" onClick={() => setZoom((z) => clampZoom(z * 1.15))} title="확대">+</button>
              <button
                type="button"
                className="btn secondary"
                title="콘텐츠에 맞춤"
                onClick={() => {
                  const boxes: { x: number; y: number; w: number; h: number }[] = [];
                  pageObjects.forEach((o) => {
                    if (o.type === "stroke") boxes.push(strokeBounds(o.content.points || []));
                    else if (o.type !== "connector") boxes.push(objPos(o));
                  });
                  pagePosts.forEach((p, i) => boxes.push(postPos(p, i)));
                  fitToWorldBoxes(boxes);
                }}
              >
                맞춤
              </button>
              <button
                type="button"
                className="btn secondary"
                title="포스트와 작업이 가장 몰린 곳으로 이동"
                onClick={() => {
                  const boxes: { x: number; y: number; w: number; h: number }[] = [];
                  pageObjects.forEach((o) => {
                    if (o.type === "stroke") boxes.push(strokeBounds(o.content.points || []));
                    else if (o.type !== "connector") boxes.push(objPos(o));
                  });
                  pagePosts.forEach((p, i) => boxes.push(postPos(p, i)));
                  fitToWorldBoxes(densestCluster(boxes));
                }}
              >
                몰린 곳
              </button>
              {canWrite && pageObjects.length > 0 ? (
                <button
                  type="button"
                  className="btn secondary"
                  title="이 페이지의 도형·텍스트 지우기"
                  onClick={() => {
                    void (async () => {
                      const ok = await confirm({
                        title: "페이지 비우기",
                        message: "이 페이지의 도형과 텍스트를 모두 지울까요? 포스트는 남습니다.",
                        confirmLabel: "비우기",
                        danger: true,
                      });
                      if (!ok || !activePageId) return;
                      await Promise.all(pageObjects.map((o) => onDeleteCanvasObject(o.id)));
                      setTemplateDismissed((prev) => ({ ...prev, [activePageId]: true }));
                    })();
                  }}
                >
                  비우기
                </button>
              ) : null}
              {sortedPages.length > 0 ? (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => {
                    setSlideshowIndex(sortedPages.findIndex((p) => p.id === activePageId));
                    setSlideshow(true);
                  }}
                >
                  ▶ 슬라이드
                </button>
              ) : null}
              {isOwner && onDeletePage && sortedPages.length > 1 ? (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => {
                    void (async () => {
                      const ok = await confirm({
                        title: "페이지 삭제",
                        message: "이 페이지를 삭제할까요?",
                        confirmLabel: "삭제",
                        danger: true,
                      });
                      if (!ok) return;
                      await onDeletePage(activePageId);
                    })();
                  }}
                >
                  페이지 삭제
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <div
          className={`sandbox-viewport${spaceDown ? " panning" : ""}${tool === "select" ? " tool-select" : ""}${tool === "pen" ? " tool-pen" : ""}${tool === "eraser" ? " tool-eraser" : ""}${tool === "text" || tool === "sticky" || tool === "shape" ? " tool-place" : ""}`}
          ref={viewportRef}
          style={{
            backgroundSize: `${GRID * zoom}px ${GRID * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
          onPointerMove={(e) => {
            if (tool !== "eraser" || !canWrite) return;
            // Preview brush while hovering; drag path is handled on window listeners.
            if (dragRef.current?.kind === "erase") return;
            setEraseCursor(screenToWorld(e.clientX, e.clientY));
          }}
          onPointerLeave={() => {
            if (dragRef.current?.kind !== "erase") setEraseCursor(null);
          }}
          onPointerDown={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest(".sandbox-item, .sandbox-post, .sandbox-resize, .sandbox-palette, .sandbox-templates-strip, .sandbox-template-catalog, .sandbox-templates")) return;
            setEditingObjectId(null);
            if (
              canWrite &&
              showTemplateStrip &&
              !templateCatalogOpen &&
              e.button === 0 &&
              !spaceDown
            ) {
              if (activePageId) setTemplateDismissed((prev) => ({ ...prev, [activePageId]: true }));
              return;
            }
            const world = screenToWorld(e.clientX, e.clientY);
            if (tool === "pen" && canWrite) {
              dragRef.current = { kind: "pen", points: [[world.x, world.y]] };
              setDraftPen([[world.x, world.y]]);
              return;
            }
            if (tool === "eraser" && canWrite && e.button === 0 && !spaceDown) {
              const erased = new Set<string>();
              dragRef.current = { kind: "erase", erased };
              setEraseCursor(world);
              eraseAt(world.x, world.y, erased);
              return;
            }
            if (
              (tool === "text" || tool === "sticky" || tool === "shape") &&
              canWrite &&
              !spaceDown &&
              e.button === 0
            ) {
              void placeAt(world.x, world.y);
              return;
            }
            if (tool === "select" && e.button === 0 && e.shiftKey) {
              dragRef.current = {
                kind: "marquee",
                x1: world.x,
                y1: world.y,
                x2: world.x,
                y2: world.y,
                shift: true,
              };
              setMarquee({ x1: world.x, y1: world.y, x2: world.x, y2: world.y });
              return;
            }
            if (e.button === 0 || e.button === 1 || spaceDown || e.button === 2) {
              e.preventDefault();
              dragRef.current = {
                kind: "pan",
                sx: e.clientX,
                sy: e.clientY,
                ox: pan.x,
                oy: pan.y,
              };
              return;
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div
            className="sandbox-world"
            style={{
              width: worldW,
              height: worldH,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "0 0",
            } as CSSProperties}
          >
            <svg className="sandbox-wires" width={worldW} height={worldH} overflow="visible">
              {connections.map((c) => {
                const from = pagePosts.find((p) => p.id === c.fromPostId);
                const to = pagePosts.find((p) => p.id === c.toPostId);
                if (!from || !to) return null;
                const fi = pagePosts.indexOf(from);
                const ti = pagePosts.indexOf(to);
                return <g key={c.id}>{postWire(from, to, fi, ti)}</g>;
              })}
              {pageObjects
                .filter((o) => o.type === "connector" && o.content.fromId && o.content.toId)
                .map((conn) => {
                  const from = pageObjects.find((o) => o.id === conn.content.fromId);
                  const to = pageObjects.find((o) => o.id === conn.content.toId);
                  if (!from || !to) return null;
                  return <g key={conn.id}>{connectorLine(from, to)}</g>;
                })}
              {pageObjects
                .filter((o) => o.type === "stroke")
                .map((stroke) => {
                  const selected = selectedObjectIds.includes(stroke.id);
                  const hit = tool === "select" || tool === "eraser";
                  const d = pointsToSvgPath(stroke.content.points || []);
                  const onStrokePointer = (e: React.PointerEvent) => {
                    if (!canWrite || !hit) return;
                    e.stopPropagation();
                    if (tool === "eraser") {
                      const world = screenToWorld(e.clientX, e.clientY);
                      const erased = new Set<string>([stroke.id]);
                      dragRef.current = { kind: "erase", erased };
                      setEraseCursor(world);
                      void onDeleteCanvasObject(stroke.id);
                      setSelectedObjectIds((prev) => prev.filter((id) => id !== stroke.id));
                      return;
                    }
                    setSelectedPostIds([]);
                    setSelectedObjectIds((prev) =>
                      e.shiftKey
                        ? prev.includes(stroke.id)
                          ? prev.filter((id) => id !== stroke.id)
                          : [...prev, stroke.id]
                        : [stroke.id],
                    );
                  };
                  return (
                    <g key={stroke.id} className={`sandbox-stroke${selected ? " selected" : ""}`}>
                      <path
                        d={d}
                        fill="none"
                        stroke={selected ? "var(--accent)" : stroke.style.stroke || "#0f766e"}
                        strokeWidth={(stroke.style.strokeWidth || 2.5) / zoom}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ pointerEvents: "none" }}
                      />
                      {hit ? (
                        <path
                          d={d}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={14 / zoom}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          style={{ pointerEvents: "stroke", cursor: tool === "eraser" ? "pointer" : "default" }}
                          onPointerDown={onStrokePointer}
                        />
                      ) : null}
                    </g>
                  );
                })}
              {draftPen ? (
                <path
                  d={pointsToSvgPath(draftPen)}
                  fill="none"
                  stroke={drawColor}
                  strokeWidth={penWidth / zoom}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.7}
                />
              ) : null}
              {tool === "eraser" && eraseCursor ? (
                <circle
                  className="sandbox-eraser-brush"
                  cx={eraseCursor.x}
                  cy={eraseCursor.y}
                  r={eraserRadius}
                  fill="rgba(15, 23, 42, 0.06)"
                  stroke="rgba(15, 23, 42, 0.45)"
                  strokeWidth={1.5 / zoom}
                  style={{ pointerEvents: "none" }}
                />
              ) : null}
            </svg>

            {marquee ? (
              <div
                className="sandbox-marquee"
                style={(() => {
                  const r = normalizeRect(marquee.x1, marquee.y1, marquee.x2, marquee.y2);
                  return { left: r.x, top: r.y, width: r.w, height: r.h };
                })()}
              />
            ) : null}

            {pageObjects
              .filter((o) => o.type !== "connector" && o.type !== "stroke")
              .map((obj) => {
                const p = objPos(obj);
                const selected = selectedObjectIds.includes(obj.id);
                const rot = objRotation(obj);
                const canRotate = obj.type === "shape";
                const kindLabel =
                  obj.type === "shape" ? "도형" : obj.type === "text" ? "텍스트" : "스티키";
                const textLabel = (obj.content.text || "").trim();
                return (
                  <div
                    key={obj.id}
                    className={`sandbox-item type-${obj.type}${selected ? " selected" : ""}`}
                    style={{
                      left: p.x,
                      top: p.y,
                      width: p.w,
                      minHeight: p.h,
                      zIndex: 10 + p.z,
                      transform: rot ? `rotate(${rot}deg)` : undefined,
                      transformOrigin: "center center",
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={`${kindLabel}${textLabel ? `: ${textLabel}` : ""}`}
                    aria-pressed={selected}
                    aria-keyshortcuts={canWrite ? "Enter Escape" : undefined}
                    data-sandbox-object-id={obj.id}
                    onFocus={(e) => {
                      if (!canWrite || e.target !== e.currentTarget || tool !== "select") return;
                      setSelectedPostIds([]);
                      setSelectedObjectIds([obj.id]);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && editingObjectId === obj.id) {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingObjectId(null);
                        e.currentTarget.focus();
                        return;
                      }
                      if (e.key !== "Enter" || e.target !== e.currentTarget) return;
                      e.preventDefault();
                      e.stopPropagation();
                      focusObjectEditor(obj.id, e.currentTarget, obj.type === "shape");
                    }}
                    onPointerDown={(e) => {
                      if (!canWrite) return;
                      e.stopPropagation();
                      if (tool === "eraser") {
                        const world = screenToWorld(e.clientX, e.clientY);
                        const erased = new Set<string>([obj.id]);
                        dragRef.current = { kind: "erase", erased };
                        setEraseCursor(world);
                        void onDeleteCanvasObject(obj.id);
                        setSelectedObjectIds((prev) => prev.filter((id) => id !== obj.id));
                        return;
                      }
                      if (e.shiftKey && tool === "select") {
                        setSelectedPostIds([]);
                        setSelectedObjectIds((prev) =>
                          prev.includes(obj.id) ? prev.filter((id) => id !== obj.id) : [...prev, obj.id],
                        );
                        return;
                      }
                      const objIds =
                        tool === "select" && selectedObjectIds.includes(obj.id)
                          ? selectedObjectIds
                          : [obj.id];
                      const postIds =
                        tool === "select" && selectedObjectIds.includes(obj.id) ? selectedPostIds : [];
                      setSelectedObjectIds(objIds);
                      setSelectedPostIds(postIds);
                      setupGroupMove(objIds, postIds);
                      seedLocalObj(obj.id, { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z });
                      dragRef.current = {
                        kind: "move-object",
                        id: obj.id,
                        ox: p.x,
                        oy: p.y,
                        ow: p.w,
                        oh: p.h,
                        oz: p.z,
                        sx: e.clientX,
                        sy: e.clientY,
                        armed: false,
                      };
                    }}
                  >
                    {obj.type === "shape" ? (
                      <>
                        <svg width={p.w} height={p.h} style={{ display: "block" }}>
                          {renderShape(obj)}
                        </svg>
                        <div
                          className={`sandbox-shape-text${editingObjectId === obj.id ? " editing" : ""}`}
                          contentEditable={canWrite && tool === "select" && editingObjectId === obj.id}
                          suppressContentEditableWarning
                          data-placeholder="더블클릭하여 입력"
                          data-sandbox-editor="true"
                          style={{
                            fontSize: obj.style.fontSize || 16,
                            fontWeight: obj.style.fontWeight || 600,
                            color: obj.style.color || "#1c1917",
                          }}
                          onDoubleClick={(e) => {
                            if (!canWrite || tool !== "select") return;
                            e.stopPropagation();
                            const item = e.currentTarget.parentElement;
                            if (item) focusObjectEditor(obj.id, item, true);
                          }}
                          onPointerDown={(e) => {
                            if (editingObjectId === obj.id) e.stopPropagation();
                          }}
                          onBlur={(e) => {
                            setEditingObjectId(null);
                            void onUpdateCanvasObject(obj.id, {
                              content: {
                                ...obj.content,
                                text: e.currentTarget.textContent || "",
                              },
                            });
                          }}
                        >
                          {obj.content.text || ""}
                        </div>
                      </>
                    ) : obj.type === "text" ? (
                      <div
                        className={`sandbox-text${editingObjectId === obj.id ? " editing" : ""}`}
                        contentEditable={canWrite && tool === "select" && editingObjectId === obj.id}
                        suppressContentEditableWarning
                        data-placeholder="더블클릭하여 입력"
                        data-sandbox-editor="true"
                        style={{
                          fontSize: obj.style.fontSize || 18,
                          fontWeight: obj.style.fontWeight || 500,
                          color: obj.style.color || "#1c1917",
                        }}
                        onDoubleClick={(e) => {
                          if (!canWrite || tool !== "select") return;
                          e.stopPropagation();
                          const item = e.currentTarget.parentElement;
                          if (item) focusObjectEditor(obj.id, item, false);
                        }}
                        onPointerDown={(e) => {
                          if (editingObjectId === obj.id) e.stopPropagation();
                        }}
                        onBlur={(e) => {
                          setEditingObjectId(null);
                          void onUpdateCanvasObject(obj.id, {
                            content: { ...obj.content, text: e.currentTarget.textContent || "" },
                          });
                        }}
                      >
                        {obj.content.text || ""}
                      </div>
                    ) : (
                      <div
                        className={`sandbox-sticky${editingObjectId === obj.id ? " editing" : ""}`}
                        style={{ background: obj.style.fill || "#fff8e7" }}
                        contentEditable={canWrite && tool === "select" && editingObjectId === obj.id}
                        suppressContentEditableWarning
                        data-placeholder="더블클릭하여 입력"
                        data-sandbox-editor="true"
                        onDoubleClick={(e) => {
                          if (!canWrite || tool !== "select") return;
                          e.stopPropagation();
                          const item = e.currentTarget.parentElement;
                          if (item) focusObjectEditor(obj.id, item, false);
                        }}
                        onPointerDown={(e) => {
                          if (editingObjectId === obj.id) e.stopPropagation();
                        }}
                        onBlur={(e) => {
                          setEditingObjectId(null);
                          void onUpdateCanvasObject(obj.id, {
                            content: { ...obj.content, text: e.currentTarget.textContent || "" },
                          });
                        }}
                      >
                        {obj.content.text || ""}
                      </div>
                    )}
                    {selected && tool === "select" && canWrite ? (
                      <>
                        <span
                          className="sandbox-resize"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            seedLocalObj(obj.id, { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z });
                            dragRef.current = {
                              kind: "resize-object",
                              id: obj.id,
                              ow: p.w,
                              oh: p.h,
                              ox: p.x,
                              oy: p.y,
                              oz: p.z,
                              sx: e.clientX,
                              sy: e.clientY,
                            };
                          }}
                        />
                        {canRotate && canWrite ? (
                          <span
                            className="sandbox-rotate"
                            title="회전"
                            aria-label="회전"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              const cx = p.x + p.w / 2;
                              const cy = p.y + p.h / 2;
                              const world = screenToWorld(e.clientX, e.clientY);
                              const startRot = objRotation(obj);
                              localRotRef.current = { ...localRotRef.current, [obj.id]: startRot };
                              setLocalRot((prev) => ({ ...prev, [obj.id]: startRot }));
                              dragRef.current = {
                                kind: "rotate-object",
                                id: obj.id,
                                cx,
                                cy,
                                startPointerDeg: pointerDeg(world.x, world.y, cx, cy),
                                startRot,
                              };
                            }}
                          />
                        ) : null}
                      </>
                    ) : null}
                  </div>
                );
              })}

            {pagePosts.map((post, index) => {
              const p = postPos(post, index);
              const selected = selectedPostIds.includes(post.id);
              return (
                <div
                  key={post.id}
                  className={`sandbox-post${selected ? " selected" : ""}`}
                  style={{
                    left: p.x,
                    top: p.y,
                    width: p.w,
                    minHeight: p.h,
                    zIndex: 20 + p.z,
                  }}
                  onPointerDown={(e) => {
                    if ((e.target as HTMLElement).closest(".sandbox-resize")) return;
                    if (!canManagePost(post, { isOwner, canWrite })) return;
                    e.stopPropagation();
                    if (e.shiftKey && tool === "select") {
                      setSelectedObjectIds([]);
                      setSelectedPostIds((prev) =>
                        prev.includes(post.id) ? prev.filter((id) => id !== post.id) : [...prev, post.id],
                      );
                      return;
                    }
                    const postIds =
                      tool === "select" && selectedPostIds.includes(post.id)
                        ? selectedPostIds
                        : [post.id];
                    const objIds =
                      tool === "select" && selectedPostIds.includes(post.id) ? selectedObjectIds : [];
                    setSelectedPostIds(postIds);
                    setSelectedObjectIds(objIds);
                    setupGroupMove(objIds, postIds);
                    seedLocalPost(post.id, { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z });
                    dragRef.current = {
                      kind: "move-post",
                      id: post.id,
                      ox: p.x,
                      oy: p.y,
                      ow: p.w,
                      oh: p.h,
                      oz: p.z,
                      sx: e.clientX,
                      sy: e.clientY,
                      armed: false,
                    };
                  }}
                >
                  {renderPost(post, { compact: true })}
                  {selected && canWrite ? (
                    <span
                      className="sandbox-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        seedLocalPost(post.id, { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z });
                        dragRef.current = {
                          kind: "resize-post",
                          id: post.id,
                          ow: p.w,
                          oh: p.h,
                          ox: p.x,
                          oy: p.y,
                          oz: p.z,
                          sx: e.clientX,
                          sy: e.clientY,
                        };
                      }}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        {!slideshow && canWrite ? (
          <aside className="sandbox-palette" aria-label="도구">
            {/* Options fly out to the LEFT of the tool stack — never stacks under 40px column */}
            {(tool === "shape" ||
              tool === "pen" ||
              tool === "sticky" ||
              tool === "text" ||
              tool === "eraser" ||
              (tool === "select" && selectionCount > 0)) && (
              <div className="sandbox-options" role="group" aria-label="도구 옵션">
                {tool === "select" ? (
                  <>
                    <p className="sandbox-opt-label">선택 {selectionCount}</p>
                    {selectedPostIds.every((id) => {
                      const post = posts.find((p) => p.id === id);
                      return !post || canManagePost(post, { isOwner, canWrite });
                    }) ? (
                      <button
                        type="button"
                        className="sandbox-opt-btn"
                        title="복제 (⌘/Ctrl+D)"
                        onClick={() => void duplicateSelection()}
                      >
                        복제
                      </button>
                    ) : null}
                    {selectedObjectIds.length > 0 ? (
                      <>
                        <p className="sandbox-opt-label">색</p>
                        <div className="sandbox-swatches">
                          {DRAW_COLORS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className="sandbox-swatch"
                              style={{ background: c }}
                              title="선택 항목 색"
                              aria-label={`색 적용 ${c}`}
                              onClick={() => void recolorSelection(c)}
                            />
                          ))}
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}

                {tool === "shape" ? (
                  <>
                    <p className="sandbox-opt-label">도형</p>
                    <div className="sandbox-options-row">
                      {SHAPE_KINDS.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`sandbox-tool small${shapeKind === s.id ? " active" : ""}`}
                          title={s.label}
                          aria-label={s.label}
                          aria-pressed={shapeKind === s.id}
                          onClick={() => setShapeKind(s.id)}
                        >
                          {s.icon}
                        </button>
                      ))}
                    </div>
                    <p className="sandbox-opt-label">색</p>
                    <div className="sandbox-swatches">
                      {DRAW_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`sandbox-swatch${drawColor === c ? " on" : ""}`}
                          style={{ background: c }}
                          aria-label={`색 ${c}`}
                          aria-pressed={drawColor === c}
                          onClick={() => setDrawColor(c)}
                        />
                      ))}
                    </div>
                  </>
                ) : null}

                {tool === "pen" ? (
                  <>
                    <p className="sandbox-opt-label">굵기</p>
                    <div className="sandbox-options-row pen-widths">
                      {PEN_WIDTHS.map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          className={`sandbox-tool small${penWidth === w.id ? " active" : ""}`}
                          title={w.label}
                          aria-label={`선 굵기 ${w.label}`}
                          aria-pressed={penWidth === w.id}
                          onClick={() => setPenWidth(w.id)}
                        >
                          <span
                            className="sandbox-pen-dot"
                            style={{ width: w.id + 2, height: w.id + 2 }}
                          />
                        </button>
                      ))}
                    </div>
                    <p className="sandbox-opt-label">색</p>
                    <div className="sandbox-swatches">
                      {DRAW_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`sandbox-swatch${drawColor === c ? " on" : ""}`}
                          style={{ background: c }}
                          aria-label={`색 ${c}`}
                          aria-pressed={drawColor === c}
                          onClick={() => setDrawColor(c)}
                        />
                      ))}
                    </div>
                  </>
                ) : null}

                {tool === "sticky" ? (
                  <>
                    <p className="sandbox-opt-label">배경</p>
                    <div className="sandbox-swatches">
                      {STICKY_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`sandbox-swatch${stickyColor === c ? " on" : ""}`}
                          style={{ background: c }}
                          aria-label={`스티키 색 ${c}`}
                          aria-pressed={stickyColor === c}
                          onClick={() => setStickyColor(c)}
                        />
                      ))}
                    </div>
                  </>
                ) : null}

                {tool === "text" ? (
                  <>
                    <p className="sandbox-opt-label">크기</p>
                    <div className="sandbox-options-row">
                      {TEXT_SIZES.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`sandbox-tool small${textSize === s.id ? " active" : ""}`}
                          title={`글자 ${s.label}`}
                          aria-pressed={textSize === s.id}
                          onClick={() => setTextSize(s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                    <p className="sandbox-opt-label">색</p>
                    <div className="sandbox-swatches">
                      {DRAW_COLORS.filter((c) => c !== "#fff8e7").map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`sandbox-swatch${drawColor === c ? " on" : ""}`}
                          style={{ background: c }}
                          aria-label={`글자 색 ${c}`}
                          aria-pressed={drawColor === c}
                          onClick={() => setDrawColor(c)}
                        />
                      ))}
                    </div>
                  </>
                ) : null}

                {tool === "eraser" ? (
                  <>
                    <p className="sandbox-opt-label">크기</p>
                    <div className="sandbox-options-row">
                      {ERASER_SIZES.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className={`sandbox-tool small${eraserRadius === s.id ? " active" : ""}`}
                          title={`지우개 ${s.label}`}
                          aria-pressed={eraserRadius === s.id}
                          onClick={() => setEraserRadius(s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            )}

            <div className="sandbox-tool-stack" role="toolbar" aria-label="그리기 도구">
              {PALETTE_TOOLS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`sandbox-tool${tool === t.id ? " active" : ""}`}
                  title={`${t.label} (${t.shortcut})`}
                  aria-label={`${t.label} (${t.shortcut})`}
                  aria-pressed={tool === t.id}
                  onClick={() => setTool(t.id)}
                >
                  <span className="sandbox-tool-icon" aria-hidden>
                    {t.icon}
                  </span>
                  <span className="sandbox-tool-key" aria-hidden>
                    {t.shortcut}
                  </span>
                </button>
              ))}
              <button
                type="button"
                className={`sandbox-tool${gridSnap ? " active" : ""}`}
                title={`붙이기 (G) — ${gridSnap ? "켜짐. 옮기면 격자에 붙음" : "꺼짐"}`}
                aria-label={`붙이기 ${gridSnap ? "켜짐" : "꺼짐"}`}
                aria-pressed={gridSnap}
                onClick={() => setGridSnap((v) => !v)}
              >
                <span className="sandbox-tool-icon" aria-hidden>
                  붙
                </span>
                <span className="sandbox-tool-key" aria-hidden>
                  G
                </span>
              </button>
            </div>
          </aside>
        ) : null}

        {!slideshow && showEmptyOnboarding && !showTemplateStrip && !showTemplateCompact && !templateCatalogOpen ? (
          <div className="sandbox-empty" aria-hidden={false}>
            <p className="sandbox-empty-title">빈 캔버스</p>
            <p className="sandbox-empty-body">
              {canWrite
                ? "스티키·텍스트·도형을 놓거나 + 로 포스트를 추가하세요. 빈 곳을 드래그하면 이동하고, 휠로 확대합니다."
                : "아직 이 페이지에 항목이 없습니다."}
            </p>
          </div>
        ) : null}

        {canWrite && !slideshow && showEmptyOnboarding ? (
          <SandboxTemplatePicker
            compact={showTemplateCompact}
            catalogOpen={templateCatalogOpen}
            onOpenCatalog={() => setTemplateCatalogOpen(true)}
            onCloseCatalog={() => setTemplateCatalogOpen(false)}
            onPick={applyTemplate}
          />
        ) : null}

        {canWrite && !showTemplateStrip && !templateCatalogOpen ? (
          <PostFab
            onClick={() => {
              const el = viewportRef.current;
              if (!el) return;
              const rect = el.getBoundingClientRect();
              const mid = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
              onAdd(null, {
                pageId: activePageId,
                x: mid.x - POST_W / 2,
                y: mid.y - POST_H / 2,
                w: POST_W,
                h: POST_H,
                z: nextZ(),
              });
            }}
          />
        ) : null}
      </div>

      {slideshow && slidePage ? (
        <div className="sandbox-slideshow">
          <div className="sandbox-slideshow-head">
            <strong>
              {slidePage.title} ({slideshowIndex + 1}/{sortedPages.length})
            </strong>
            <div className="sandbox-slideshow-nav">
              <button type="button" className="btn secondary" disabled={slideshowIndex <= 0} onClick={() => setSlideshowIndex((i) => i - 1)}>←</button>
              <button type="button" className="btn secondary" disabled={slideshowIndex >= sortedPages.length - 1} onClick={() => setSlideshowIndex((i) => i + 1)}>→</button>
              <button type="button" className="btn secondary" onClick={() => setSlideshow(false)}>닫기</button>
            </div>
          </div>
          <div className="sandbox-slideshow-body">
            <SandboxSlidePreview
              pageId={slidePage.id}
              canvasObjects={canvasObjects}
              posts={posts}
              defaultPageId={sortedPages[0]?.id}
              renderPost={renderPost}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SandboxSlidePreview({
  pageId,
  canvasObjects,
  posts,
  defaultPageId,
  renderPost,
}: {
  pageId: string;
  canvasObjects: CanvasObject[];
  posts: Post[];
  defaultPageId?: string;
  renderPost: SandboxLayoutProps["renderPost"];
}) {
  const objs = canvasObjects.filter((o) => o.pageId === pageId);
  const pagePosts = posts.filter((p) => (p.position.pageId ?? defaultPageId) === pageId);
  return (
    <div className="sandbox-slide-canvas">
      <svg className="sandbox-wires" width="100%" height="100%" viewBox="0 0 900 600">
        {objs
          .filter((o) => o.type === "stroke")
          .map((stroke) => (
            <path
              key={stroke.id}
              d={pointsToSvgPath(stroke.content.points || [])}
              fill="none"
              stroke={stroke.style.stroke || "#0f766e"}
              strokeWidth={stroke.style.strokeWidth || 2.5}
            />
          ))}
      </svg>
      {objs
        .filter((o) => o.type !== "connector" && o.type !== "stroke")
        .map((obj) => (
          <div
            key={obj.id}
            className={`sandbox-item type-${obj.type}`}
            style={{
              left: obj.x * 0.45,
              top: obj.y * 0.45,
              width: (obj.w || 120) * 0.45,
              minHeight: (obj.h || 80) * 0.45,
            }}
          >
            {obj.type === "text" ? (
              <div className="sandbox-text" style={{ fontSize: (obj.style.fontSize || 18) * 0.45 }}>
                {obj.content.text}
              </div>
            ) : obj.type === "sticky" ? (
              <div className="sandbox-sticky" style={{ background: obj.style.fill || "#fff8e7", fontSize: "0.75rem" }}>
                {obj.content.text}
              </div>
            ) : (
              <div className="sandbox-shape-preview" />
            )}
          </div>
        ))}
      {pagePosts.map((post, i) => (
        <div
          key={post.id}
          className="sandbox-post"
          style={{
            left: (post.position.x ?? 80 + (i % 2) * 280) * 0.45,
            top: (post.position.y ?? 80) * 0.45,
            width: (post.position.w ?? 280) * 0.45,
          }}
        >
          {renderPost(post, { compact: true })}
        </div>
      ))}
    </div>
  );
}
