import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "details > summary:first-child",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function listFocusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((el) => {
    if (el.getAttribute("aria-hidden") === "true" || el.getClientRects().length === 0) return false;
    // Skip elements that cannot receive focus (hidden / zero size display:none)
    if (el.tabIndex < 0 && !el.matches("a[href],button,textarea,input,select")) return false;
    const style = window.getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none") return false;
    return true;
  });
}

export type ModalChromeOptions = {
  /** Close handler (backdrop product rules stay with the caller). */
  onClose: () => void;
  /** Prefer this element for initial focus when present inside the dialog. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /**
   * When false, Escape and Tab trap pause (e.g. nested MediaViewer).
   * Focus is still restored when the consuming modal unmounts.
   * @default true
   */
  trapActive?: boolean;
};

/**
 * Shared modal chrome: Escape-to-close, Tab focus trap, initial focus, restore focus on unmount.
 * Attach `containerRef` to the dialog panel (role="dialog" / form), not the backdrop.
 */
export function useModalChrome({
  onClose,
  initialFocusRef,
  trapActive = true,
}: ModalChromeOptions) {
  const containerRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const initialFocusRefStable = initialFocusRef;

  // Save / restore focus for the lifetime of the modal mount.
  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusId = window.requestAnimationFrame(() => {
      const root = containerRef.current;
      if (!root) return;

      const preferred = initialFocusRefStable?.current;
      if (preferred && root.contains(preferred)) {
        preferred.focus();
        return;
      }

      const first = listFocusable(root)[0];
      if (first) {
        first.focus();
        return;
      }

      if (!root.hasAttribute("tabindex")) root.tabIndex = -1;
      root.focus();
    });

    return () => {
      window.cancelAnimationFrame(focusId);
      const prev = previousFocusRef.current;
      if (prev && document.contains(prev) && typeof prev.focus === "function") {
        try {
          prev.focus();
        } catch {
          /* element may no longer be focusable */
        }
      }
    };
  }, [initialFocusRefStable]);

  // Escape + Tab trap while active.
  useEffect(() => {
    if (!trapActive) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key !== "Tab") return;

      const root = containerRef.current;
      if (!root) return;

      const items = listFocusable(root);
      if (items.length === 0) {
        e.preventDefault();
        if (!root.hasAttribute("tabindex")) root.tabIndex = -1;
        root.focus();
        return;
      }

      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const inside = active ? root.contains(active) : false;

      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [trapActive]);

  return { containerRef };
}
