import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type Ctx = {
  collapsed: ReadonlySet<string>;
  toggle: (id: string) => void;
};

const CollapsedCtx = createContext<Ctx | null>(null);

function storageKey(boardId: string): string {
  return `tboard.collapsed.${boardId}`;
}

function readStored(boardId: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey(boardId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function CollapsedSectionsProvider({
  boardId,
  children,
}: {
  boardId: string;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(
    () => new Set(boardId ? readStored(boardId) : []),
  );

  const toggle = useCallback(
    (id: string) => {
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        try {
          localStorage.setItem(storageKey(boardId), JSON.stringify([...next]));
        } catch {
          // ignore quota
        }
        return next;
      });
    },
    [boardId],
  );

  const value = useMemo(() => ({ collapsed, toggle }), [collapsed, toggle]);
  return <CollapsedCtx.Provider value={value}>{children}</CollapsedCtx.Provider>;
}

export function useCollapsedSections(): Ctx {
  return useContext(CollapsedCtx) || { collapsed: new Set<string>(), toggle: () => undefined };
}
