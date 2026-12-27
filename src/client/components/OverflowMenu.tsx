import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

export type OverflowSubmenuItem = {
  label: string;
  onClick: () => void;
  active?: boolean;
};

export type OverflowMenuItem = {
  label: string;
  onClick?: () => void;
  danger?: boolean;
  dividerBefore?: boolean;
  submenu?: {
    title: string;
    searchable?: boolean;
    emptyText?: string;
    items: OverflowSubmenuItem[];
  };
};

type Props = {
  items: OverflowMenuItem[];
  header?: ReactNode;
  label?: string;
  children?: ReactNode;
  icon?: IconName;
  restoreFocusOnSelect?: boolean;
};

type PanelPos = { top: number; left: number; maxHeight: number };

const VIEW_MARGIN = 8;
const PANEL_GAP = 6;

// allow: SIZE_OK — co-located panel CSS plus menu keyboard; task forbids splitting files
function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}

function listMenuItems(panel: HTMLElement | null): HTMLElement[] {
  if (!panel) return [];
  return [...panel.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

function isImeKey(e: KeyboardEvent): boolean {
  return e.isComposing || e.key === "Process";
}

export function OverflowMenu({
  items,
  header,
  label = "더보기",
  children,
  icon = "more",
  restoreFocusOnSelect,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PanelPos | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [submenuKey, setSubmenuKey] = useState<string | null>(null);
  const [subQuery, setSubQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const menuId = useId();

  const activeSubmenu = submenuKey
    ? items.find((it) => it.label === submenuKey && it.submenu)?.submenu ?? null
    : null;

  const filteredSubItems = activeSubmenu
    ? activeSubmenu.items.filter((sub) => {
        const q = subQuery.trim().toLowerCase();
        return !q || sub.label.toLowerCase().includes(q);
      })
    : [];

  function closeMenu(refocusTrigger = false) {
    setOpen(false);
    setSubmenuKey(null);
    setSubQuery("");
    if (refocusTrigger) triggerRef.current?.focus();
  }

  function placePanel() {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const pw = panel.offsetWidth || 180;
    const contentH = panel.scrollHeight || panel.offsetHeight;
    const limit = Math.max(48, window.innerHeight - VIEW_MARGIN * 2);
    const below = Math.max(0, window.innerHeight - rect.bottom - PANEL_GAP - VIEW_MARGIN);
    const above = Math.max(0, rect.top - PANEL_GAP - VIEW_MARGIN);
    const openUp = contentH > below && above > below;
    let maxHeight = Math.min(limit, Math.floor(openUp ? above : below));
    if (maxHeight < 48) maxHeight = limit;
    const visible = Math.min(contentH || maxHeight, maxHeight);
    let top = openUp ? rect.top - PANEL_GAP - visible : rect.bottom + PANEL_GAP;
    top = Math.min(Math.max(VIEW_MARGIN, top), window.innerHeight - VIEW_MARGIN - visible);
    let left = rect.right - pw;
    left = Math.min(Math.max(VIEW_MARGIN, left), Math.max(VIEW_MARGIN, window.innerWidth - pw - VIEW_MARGIN));
    const next = {
      top: Math.round(top),
      left: Math.round(left),
      maxHeight: Math.round(maxHeight),
    };
    setPos((prev) =>
      prev &&
      prev.top === next.top &&
      prev.left === next.left &&
      prev.maxHeight === next.maxHeight
        ? prev
        : next,
    );
  }

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    placePanel();
    const id = requestAnimationFrame(() => placePanel());
    return () => cancelAnimationFrame(id);
  }, [open, items.length, submenuKey, filteredSubItems.length]);

  const panelPlaced = pos !== null;
  useLayoutEffect(() => {
    if (!open || !panelPlaced) return;
    if (activeSubmenu?.searchable && searchInputRef.current) {
      searchInputRef.current.focus();
      return;
    }
    const menuItems = listMenuItems(panelRef.current);
    menuItems[wrapIndex(activeIndex, menuItems.length)]?.focus();
  }, [open, activeIndex, panelPlaced, submenuKey]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      closeMenu(false);
    }
    function onKey(e: KeyboardEvent) {
      if (isImeKey(e)) return;

      if (e.key === "Escape") {
        e.preventDefault();
        if (submenuKey) {
          setSubmenuKey(null);
          setSubQuery("");
          setActiveIndex(0);
          return;
        }
        closeMenu(true);
        return;
      }

      if (e.key === "Tab") {
        closeMenu(true);
        return;
      }

      // Let typing work normally inside submenu search input.
      if (document.activeElement instanceof HTMLInputElement) {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      }

      const menuItems = listMenuItems(panelRef.current);
      const n = menuItems.length;
      if (n === 0) return;
      const current = menuItems.findIndex((el) => el === document.activeElement);

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex(wrapIndex((current < 0 ? -1 : current) + 1, n));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex(wrapIndex((current < 0 ? 0 : current) - 1, n));
        return;
      }
      if (e.key === "Home") {
        e.preventDefault();
        setActiveIndex(0);
        return;
      }
      if (e.key === "End") {
        e.preventDefault();
        setActiveIndex(n - 1);
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        const focused = current < 0 ? undefined : menuItems[current];
        if (!focused) return;
        e.preventDefault();
        focused.click();
      }
    }
    function onReposition(e: Event) {
      const target = e.target;
      if (target instanceof Node && panelRef.current?.contains(target)) return;
      placePanel();
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, submenuKey]);

  if (!items.length && !header && !children) return null;

  const panel =
    open && typeof document !== "undefined" ? (
      createPortal(
        <div
          ref={panelRef}
          className="overflow-panel"
          id={menuId}
          role="menu"
          style={
            pos
              ? {
                  top: pos.top,
                  left: pos.left,
                  maxHeight: pos.maxHeight,
                  visibility: "visible",
                }
              : { top: 0, left: 0, visibility: "hidden" }
          }
        >
          {activeSubmenu ? (
            <>
              <div className="overflow-sub-head">
                <button
                  type="button"
                  className="overflow-sub-back"
                  aria-label="이전 메뉴로"
                  onClick={() => {
                    setSubmenuKey(null);
                    setSubQuery("");
                    setActiveIndex(0);
                  }}
                >
                  ‹ {activeSubmenu.title}
                </button>
              </div>
              {activeSubmenu.searchable ? (
                <input
                  ref={searchInputRef}
                  type="search"
                  className="overflow-sub-search"
                  placeholder="보드 검색…"
                  aria-label="보드 검색"
                  value={subQuery}
                  onChange={(e) => setSubQuery(e.target.value)}
                />
              ) : null}
              <div className="overflow-sub-list">
                {filteredSubItems.length > 0 ? (
                  filteredSubItems.map((sub, idx) => (
                    <button
                      key={`${sub.label}-${idx}`}
                      type="button"
                      role="menuitem"
                      tabIndex={idx === activeIndex ? 0 : -1}
                      className={`overflow-item${sub.active ? " is-active" : ""}`}
                      onClick={() => {
                        closeMenu(Boolean(restoreFocusOnSelect));
                        sub.onClick();
                      }}
                    >
                      {sub.label}
                    </button>
                  ))
                ) : (
                  <p className="overflow-sub-empty">
                    {activeSubmenu.emptyText || "일치하는 항목이 없습니다."}
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              {header ? <div className="overflow-header">{header}</div> : null}
              {items.map((item, i) => (
                <div key={item.label} className="overflow-entry">
                  {item.dividerBefore ? <div className="overflow-divider" role="separator" /> : null}
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={i === activeIndex ? 0 : -1}
                    className={`overflow-item ${item.danger ? "danger" : ""} ${item.submenu ? "has-sub" : ""}`}
                    onClick={() => {
                      if (item.submenu) {
                        setSubmenuKey(item.label);
                        setSubQuery("");
                        setActiveIndex(0);
                        return;
                      }
                      closeMenu(Boolean(restoreFocusOnSelect));
                      item.onClick?.();
                    }}
                  >
                    <span>{item.label}</span>
                    {item.submenu ? <span className="overflow-chevron" aria-hidden>›</span> : null}
                  </button>
                </div>
              ))}
              {children}
            </>
          )}
        </div>,
        document.body,
      )
    ) : null;

  return (
    <div
      className="overflow-menu"
      ref={rootRef}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        className="overflow-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          if (!open) {
            setActiveIndex(0);
            setSubmenuKey(null);
            setSubQuery("");
          }
          setOpen((v) => !v);
        }}
      >
        <Icon name={icon} size={16} />
      </button>
      {panel}
      <style>{`
        .overflow-menu {
          position: relative;
          flex-shrink: 0;
        }
        .overflow-trigger {
          display: inline-grid;
          place-items: center;
          width: 1.75rem;
          height: 1.75rem;
          padding: 0;
          border: none;
          border-radius: 8px;
          background: transparent;
          color: rgba(28, 25, 23, 0.45);
          font-size: 1.05rem;
          line-height: 1;
          letter-spacing: 0.05em;
          cursor: pointer;
        }
        .overflow-trigger:hover,
        .overflow-trigger[aria-expanded="true"] {
          background: rgba(28, 25, 23, 0.06);
          color: rgba(28, 25, 23, 0.7);
        }
        .overflow-panel {
          position: fixed;
          z-index: var(--z-popover, 80);
          min-width: 11.5rem;
          max-width: min(17rem, calc(100vw - 16px));
          padding: 0.4rem;
          border-radius: 12px;
          border: 1px solid rgba(28, 25, 23, 0.1);
          background: #fffefb;
          box-shadow: 0 12px 32px rgba(28, 25, 23, 0.16);
          display: grid;
          gap: 0.12rem;
          align-content: start;
          overflow-y: auto;
          overscroll-behavior: contain;
        }
        .overflow-header {
          padding: 0.25rem 0.35rem 0.45rem;
          margin-bottom: 0.15rem;
          border-bottom: 1px solid rgba(28, 25, 23, 0.08);
        }
        .overflow-entry {
          display: contents;
        }
        .overflow-divider {
          height: 1px;
          margin: 0.2rem 0.35rem;
          background: rgba(28, 25, 23, 0.08);
        }
        .overflow-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.5rem;
          width: 100%;
          text-align: left;
          border: none;
          background: transparent;
          border-radius: 8px;
          padding: 0.5rem 0.7rem;
          font-size: 0.85rem;
          font-weight: 600;
          color: rgba(28, 25, 23, 0.82);
          cursor: pointer;
          line-height: 1.35;
        }
        .overflow-item:hover {
          background: rgba(28, 25, 23, 0.05);
          color: var(--ink);
        }
        .overflow-item.is-active {
          color: var(--accent);
          background: var(--accent-soft);
        }
        .overflow-item:focus {
          outline: none;
        }
        .overflow-item:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
          background: rgba(28, 25, 23, 0.05);
          color: var(--ink);
        }
        .overflow-item.danger {
          color: var(--accent-2);
        }
        .overflow-item.danger:hover,
        .overflow-item.danger:focus-visible {
          background: rgba(194, 65, 12, 0.08);
        }
        .overflow-chevron {
          color: rgba(28, 25, 23, 0.42);
          font-size: 1rem;
          line-height: 1;
        }
        .overflow-sub-head {
          padding-bottom: 0.3rem;
          margin-bottom: 0.15rem;
          border-bottom: 1px solid rgba(28, 25, 23, 0.08);
        }
        .overflow-sub-back {
          display: flex;
          align-items: center;
          gap: 0.3rem;
          width: 100%;
          border: none;
          background: transparent;
          border-radius: 8px;
          padding: 0.38rem 0.5rem;
          font-size: 0.84rem;
          font-weight: 700;
          color: var(--ink);
          cursor: pointer;
          text-align: left;
        }
        .overflow-sub-back:hover {
          background: rgba(28, 25, 23, 0.05);
        }
        .overflow-sub-search {
          width: 100%;
          height: 2rem;
          padding: 0 0.6rem;
          margin-bottom: 0.25rem;
          border: 1px solid rgba(28, 25, 23, 0.14);
          border-radius: 8px;
          background: #fff;
          font-size: 0.82rem;
          color: var(--ink);
        }
        .overflow-sub-search:focus {
          outline: none;
          border-color: var(--accent);
        }
        .overflow-sub-list {
          display: grid;
          gap: 0.1rem;
          max-height: 14rem;
          overflow-y: auto;
        }
        .overflow-sub-empty {
          margin: 0;
          padding: 0.55rem 0.6rem;
          font-size: 0.8rem;
          color: var(--muted);
          text-align: center;
        }
      `}</style>
    </div>
  );
}
