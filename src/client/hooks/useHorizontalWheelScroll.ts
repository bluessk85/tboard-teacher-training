import { useEffect, type RefObject } from "react";

/**
 * Only Shift+wheel remaps to horizontal scroll.
 * Plain mouse wheel stays vertical (nested scrollers / page).
 */
export function useHorizontalWheelScroll(
  ref: RefObject<HTMLElement | null>,
  opts?: { enabled?: boolean },
) {
  const enabled = opts?.enabled ?? true;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (!target || !el.contains(target)) return;

      const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
      if (delta === 0) return;

      const maxX = el.scrollWidth - el.clientWidth;
      if (maxX <= 1) return;

      el.scrollLeft = Math.min(maxX, Math.max(0, el.scrollLeft + delta));
      e.preventDefault();
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref, enabled]);
}
