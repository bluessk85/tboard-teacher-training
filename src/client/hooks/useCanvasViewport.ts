import { useCallback, useEffect, useRef, useState } from "react";

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2.5;

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function useCanvasViewport(initialPan = { x: 0, y: 0 }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(initialPan);
  const [spaceDown, setSpaceDown] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.code === "Space" && !(e.target as HTMLElement).closest("input, textarea, [contenteditable]")) {
        e.preventDefault();
        setSpaceDown(true);
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.code === "Space") setSpaceDown(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      setZoom((z) => {
        const next = clamp(z * factor, MIN_ZOOM, MAX_ZOOM);
        setPan((p) => ({
          x: mx - ((mx - p.x) * next) / z,
          y: my - ((my - p.y) * next) / z,
        }));
        return next;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  function screenToWorld(clientX: number, clientY: number) {
    const el = viewportRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: (clientX - rect.left - panRef.current.x) / zoomRef.current,
      y: (clientY - rect.top - panRef.current.y) / zoomRef.current,
    };
  }

  function fitToWorldBoxes(
    boxes: readonly { x: number; y: number; w: number; h: number }[],
    padding = 48,
  ) {
    const el = viewportRef.current;
    if (!el || !boxes.length) {
      setZoom(1);
      return;
    }
    const minX = Math.min(...boxes.map((b) => b.x)) - padding;
    const minY = Math.min(...boxes.map((b) => b.y)) - padding;
    const maxX = Math.max(...boxes.map((b) => b.x + b.w)) + padding;
    const maxY = Math.max(...boxes.map((b) => b.y + b.h)) + padding;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const { width, height } = el.getBoundingClientRect();
    const z = clamp(Math.min(width / bw, height / bh, 1.5) * 0.92, MIN_ZOOM, MAX_ZOOM);
    setZoom(z);
    setPan({
      x: (width - bw * z) / 2 - minX * z,
      y: (height - bh * z) / 2 - minY * z,
    });
  }

  /** Put world point (wx, wy) at the viewport center. Optional zoom is applied first. */
  const centerOnWorld = useCallback((wx: number, wy: number, nextZoom?: number) => {
    const el = viewportRef.current;
    const z = nextZoom ?? zoomRef.current;
    if (nextZoom != null) setZoom(nextZoom);
    if (!el) return false;
    const { width, height } = el.getBoundingClientRect();
    if (width < 8 || height < 8) return false;
    setPan({
      x: width / 2 - wx * z,
      y: height / 2 - wy * z,
    });
    return true;
  }, []);

  return {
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
    clampZoom: (z: number) => clamp(z, MIN_ZOOM, MAX_ZOOM),
  };
}
