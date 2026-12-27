import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useCollapsedSections } from "../../lib/collapsedSections";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Post } from "@shared/types";
import {
  moveBetweenContainers,
  placementsFromContainers,
  type PostPlacement,
} from "../../lib/postDnd";

export type DndSection = {
  id: string;
  title: string;
  posts: Post[];
};

export type SectionDragBind = {
  setNodeRef: (node: HTMLElement | null) => void;
  style: React.CSSProperties;
  handleProps: React.HTMLAttributes<HTMLElement>;
  isDragging: boolean;
};

type DragBind = {
  setNodeRef: (node: HTMLElement | null) => void;
  style: React.CSSProperties;
  attributes: React.HTMLAttributes<HTMLElement>;
  listeners?: React.HTMLAttributes<HTMLElement>;
};

type Props = {
  sections: DndSection[];
  canDrag: boolean;
  canDragSections?: boolean;
  orientation?: "vertical" | "horizontal";
  sectionOrientation?: "vertical" | "horizontal";
  onPlacements: (placements: PostPlacement[]) => void | Promise<void>;
  onReorderSections?: (ids: string[]) => void | Promise<void>;
  renderSection: (section: DndSection, body: ReactNode, sectionDrag?: SectionDragBind) => ReactNode;
  renderPost: (post: Post, drag?: DragBind) => ReactNode;
  renderTrailer?: (section: DndSection) => ReactNode;
  nullSectionKey?: string;
};

function SortablePostShell({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled?: boolean;
  children: (drag: DragBind & { isDragging: boolean }) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
    data: { type: "post" },
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };
  return (
    <>
      {children({
        setNodeRef,
        style,
        attributes: attributes as React.HTMLAttributes<HTMLElement>,
        listeners: disabled ? undefined : (listeners as React.HTMLAttributes<HTMLElement>),
        isDragging,
      })}
    </>
  );
}

function SortableSectionShell({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled?: boolean;
  children: (drag: SectionDragBind) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
    data: { type: "section" },
  });
  return (
    <>
      {children({
        setNodeRef,
        style: {
          transform: CSS.Transform.toString(transform),
          transition,
          opacity: isDragging ? 0.85 : 1,
        },
        handleProps: disabled
          ? {}
          : ({ ...attributes, ...listeners, style: { cursor: "grab" } } as React.HTMLAttributes<HTMLElement>),
        isDragging,
      })}
    </>
  );
}

function DroppableSection({
  id,
  children,
  className,
}: {
  id: string;
  children: ReactNode;
  className?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data: { type: "section-drop" } });
  return (
    <div
      ref={setNodeRef}
      className={className}
      style={isOver ? { outline: "2px dashed rgba(15,118,110,0.35)", outlineOffset: 4 } : undefined}
    >
      {children}
    </div>
  );
}

export function MultiSectionPostDnd({
  sections,
  canDrag,
  canDragSections = false,
  orientation = "vertical",
  sectionOrientation,
  onPlacements,
  onReorderSections,
  renderSection,
  renderPost,
  renderTrailer,
  nullSectionKey = "all",
}: Props) {
  const [sectionOrder, setSectionOrder] = useState(() => sections.map((s) => s.id));
  const [items, setItems] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(sections.map((s) => [s.id, s.posts.map((p) => p.id)])),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeKind, setActiveKind] = useState<"post" | "section" | null>(null);
  const { collapsed } = useCollapsedSections();
  function sectionClass(id: string): string {
    return collapsed.has(id) ? "dnd-section is-collapsed" : "dnd-section";
  }

  const signature = sections.map((s) => `${s.id}:${s.posts.map((p) => p.id).join(",")}`).join("|");
  const sectionSig = sections.map((s) => s.id).join("|");

  useEffect(() => {
    setItems(Object.fromEntries(sections.map((s) => [s.id, s.posts.map((p) => p.id)])));
  }, [signature, sections]);

  useEffect(() => {
    setSectionOrder(sections.map((s) => s.id));
  }, [sectionSig, sections]);

  const postById = useMemo(() => {
    const map = new Map<string, Post>();
    for (const s of sections) for (const p of s.posts) map.set(p.id, p);
    return map;
  }, [sections]);

  const sectionById = useMemo(() => {
    const map = new Map<string, DndSection>();
    for (const s of sections) map.set(s.id, s);
    return map;
  }, [sections]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const postStrategy =
    orientation === "horizontal" ? horizontalListSortingStrategy : verticalListSortingStrategy;
  const secStrategy =
    (sectionOrientation || (orientation === "horizontal" ? "vertical" : "horizontal")) ===
    "horizontal"
      ? horizontalListSortingStrategy
      : verticalListSortingStrategy;

  function findContainer(id: string): string | undefined {
    if (id in items) return id;
    return Object.keys(items).find((key) => items[key].includes(id));
  }

  function onDragStart(event: DragStartEvent) {
    const id = String(event.active.id);
    const kind = (event.active.data.current?.type as "post" | "section") || "post";
    setActiveId(id);
    setActiveKind(kind);
  }

  function onDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;
    if (active.data.current?.type === "section") return;
    if (active.data.current?.type !== "post") return;
    const result = moveBetweenContainers(items, String(active.id), String(over.id), findContainer);
    if (result) setItems(result);
  }

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    const kind = activeKind;
    setActiveId(null);
    setActiveKind(null);
    if (!over) return;

    if (kind === "section" && onReorderSections) {
      const oldIndex = sectionOrder.indexOf(String(active.id));
      const newIndex = sectionOrder.indexOf(String(over.id));
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
      const next = arrayMove(sectionOrder, oldIndex, newIndex);
      setSectionOrder(next);
      await onReorderSections(next.filter((id) => id !== nullSectionKey && id !== "default"));
      return;
    }

    if (kind === "post" || active.data.current?.type === "post") {
      const result =
        moveBetweenContainers(items, String(active.id), String(over.id), findContainer) || items;
      setItems(result);
      await onPlacements(placementsFromContainers(result, nullSectionKey));
    }
  }

  const orderedSections = sectionOrder
    .map((id) => {
      const base = sectionById.get(id);
      if (!base) return null;
      const ids = items[id] || [];
      return {
        ...base,
        posts: ids.map((pid) => postById.get(pid)).filter(Boolean) as Post[],
      };
    })
    .filter(Boolean) as DndSection[];

  if (!canDrag && !canDragSections) {
    const trackClass =
      orientation === "horizontal" ? "dnd-track horizontal" : "dnd-track vertical";
    return (
      <>
        {orderedSections.map((section) => (
          <div key={section.id} className={sectionClass(section.id)}>

            {renderSection(
              section,
              <div className={trackClass}>
                {section.posts.map((post) => (
                  <div key={post.id} className="dnd-item">
                    {renderPost(post)}
                  </div>
                ))}
                {renderTrailer?.(section)}
              </div>,
            )}
          </div>
        ))}
      </>
    );
  }

  const activePost = activeKind === "post" && activeId ? postById.get(activeId) : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={(e) => void onDragEnd(e)}
    >
      <SortableContext items={canDragSections ? sectionOrder : []} strategy={secStrategy}>
        {orderedSections.map((section) => {
          const ids = items[section.id] || [];
          const isRealSection = section.id !== nullSectionKey && section.id !== "default";
          const body = (
            <DroppableSection
              id={section.id}
              className={orientation === "horizontal" ? "dnd-track horizontal" : "dnd-track vertical"}
            >
              <SortableContext items={canDrag ? ids : []} strategy={postStrategy}>
                {(section.posts.length
                  ? section.posts
                  : ids.map((id) => postById.get(id)).filter(Boolean)
                ).map((post) => (
                  <SortablePostShell key={post!.id} id={post!.id} disabled={!canDrag}>
                    {(drag) => (
                      <div
                        ref={drag.setNodeRef}
                        style={drag.style}
                        {...drag.attributes}
                        className="dnd-item"
                      >
                        {renderPost(post!, {
                          setNodeRef: () => {},
                          style: {},
                          attributes: {},
                          listeners: drag.listeners,
                        })}
                      </div>
                    )}
                  </SortablePostShell>
                ))}
              </SortableContext>
              {renderTrailer?.(section)}
            </DroppableSection>
          );

          if (canDragSections && isRealSection) {
            return (
              <SortableSectionShell key={section.id} id={section.id}>
                {(sectionDrag) => (
                  <div
                    ref={sectionDrag.setNodeRef}
                    style={sectionDrag.style}
                    className={sectionClass(section.id)}
                  >
                    {renderSection(section, body, sectionDrag)}
                  </div>
                )}
              </SortableSectionShell>
            );
          }

          return (
            <div key={section.id} className={sectionClass(section.id)}>
              {renderSection(section, body)}
            </div>
          );
        })}
      </SortableContext>
      <DragOverlay dropAnimation={null}>
        {activePost ? (
          <div style={{ opacity: 0.92, cursor: "grabbing" }}>{renderPost(activePost)}</div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
