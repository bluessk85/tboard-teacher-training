import {
  Children,
  cloneElement,
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { SortableContext } from "@dnd-kit/sortable";
import { postWidthPx } from "@shared/types";
import type { LayoutProps } from "./BoardLayout";
import { MultiSectionPostDnd } from "../dnd/MultiSectionPostDnd";
import { SectionHeadRow } from "../SectionHeadRow";
import { groupPostsBySections } from "../../lib/postDnd";
import { shouldShowLayoutEmpty } from "@shared/boardSearch";
import { PostFab } from "../PostFab";
import { LayoutEmpty } from "./LayoutEmpty";
import "../../styles/format-wall.css";

const WALL_GAP_PX = 16;
const WALL_MOBILE_QUERY = "(max-width: 560px)";

type WallStyle = CSSProperties & {
  "--wall-col": string;
  "--wall-post-w": string;
  "--wall-col-count": number;
};

function wallColumnsForWidth(width: number, postWidth: number): number {
  if (typeof window !== "undefined" && window.matchMedia(WALL_MOBILE_QUERY).matches) {
    return 1;
  }
  if (!Number.isFinite(width) || width <= 0) return 1;
  return Math.max(1, Math.floor((width + WALL_GAP_PX) / (postWidth + WALL_GAP_PX)));
}

function useWallColumns(postWidth: number) {
  const wallRef = useRef<HTMLDivElement>(null);
  const [colCount, setColCount] = useState(1);

  useEffect(() => {
    const node = wallRef.current;
    if (!node) return;

    const update = (width: number) => {
      const next = wallColumnsForWidth(width, postWidth);
      setColCount((prev) => (prev === next ? prev : next));
    };
    const measure = () => {
      const style = window.getComputedStyle(node);
      const padding =
        (Number.parseFloat(style.paddingLeft) || 0) +
        (Number.parseFloat(style.paddingRight) || 0);
      update(node.getBoundingClientRect().width - padding);
    };

    measure();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
        const entry = entries[0];
        if (entry) update(entry.contentRect.width);
      });
    observer?.observe(node);
    if (!observer) window.addEventListener("resize", measure);
    const mobile = window.matchMedia(WALL_MOBILE_QUERY);
    mobile.addEventListener("change", measure);
    return () => {
      observer?.disconnect();
      if (!observer) window.removeEventListener("resize", measure);
      mobile.removeEventListener("change", measure);
    };
  }, [postWidth]);

  return { wallRef, colCount };
}

function isSortableContext(
  node: ReactNode,
): node is ReactElement<{ children?: ReactNode }> {
  return isValidElement(node) && node.type === SortableContext;
}

function isDndItem(node: ReactNode): node is ReactElement<{ className?: string }> {
  if (!isValidElement<{ className?: string }>(node)) return false;
  return (
    typeof node.props.className === "string" &&
    node.props.className.split(/\s+/).includes("dnd-item")
  );
}

function wallColumnNodes(items: ReactNode[], colCount: number): ReactNode[] {
  const columns: ReactNode[][] = Array.from({ length: colCount }, () => []);
  items.forEach((item, index) => {
    columns[index % colCount]!.push(item);
  });
  return columns.map((column, index) => (
    <div className="wall-masonry-col" data-wall-column={index} key={index}>
      {column}
    </div>
  ));
}

/**
 * MultiSectionPostDnd owns the flat sortable list. Wrap that list in explicit
 * flex columns without changing its order: index % colCount keeps cards in
 * stable row-major lanes even when a card's content height changes.
 */
function columnizeTrack(track: ReactNode, colCount: number): ReactNode {
  if (!isValidElement<{ children?: ReactNode }>(track)) return track;
  const direct = Children.toArray(track.props.children);
  const sortableIndex = direct.findIndex(isSortableContext);

  if (sortableIndex >= 0) {
    const sortable = direct[sortableIndex];
    if (!isSortableContext(sortable)) return track;
    const items = Children.toArray(sortable.props.children);
    const nextSortable = cloneElement(
      sortable,
      undefined,
      <div className="wall-masonry" data-wall-columns={colCount}>
        {wallColumnNodes(items, colCount)}
      </div>,
    );
    const next = [...direct];
    next[sortableIndex] = nextSortable;
    return cloneElement(track, undefined, next);
  }

  const items = direct.filter(isDndItem);
  const rest = direct.filter((node) => !isDndItem(node));
  return cloneElement(
    track,
    undefined,
    <div className="wall-masonry" data-wall-columns={colCount}>
      {wallColumnNodes(items, colCount)}
    </div>,
    ...rest,
  );
}

/** Padlet Wall: stable row-major masonry with optional sections. */
export function WallLayout({
  board,
  sections,
  posts,
  searchQuery = "",
  canWrite,
  isOwner,
  sectionsEnabled,
  onAdd,
  onAddSection,
  onRenameSection,
  onDeleteSection,
  onReorderPosts,
  onReorderSections,
  renderPost,
}: LayoutProps & { sectionsEnabled?: boolean }) {
  const canDrag = Boolean(isOwner && onReorderPosts);
  const postW = postWidthPx(board.settings.cardSize);
  const useSections = Boolean(sectionsEnabled && sections.length > 0);
  const groups = useMemo(
    () =>
      useSections
        ? groupPostsBySections(sections, posts)
        : [{ id: "all", title: "", posts }],
    [posts, sections, useSections],
  );
  const { wallRef, colCount } = useWallColumns(postW);
  const wallStyle: WallStyle = {
    "--wall-col": `${postW}px`,
    "--wall-post-w": `${postW}px`,
    "--wall-col-count": colCount,
  };
  const firstSectionId = useSections ? (groups[0]?.id ?? null) : null;
  const addSectionBtn =
    sectionsEnabled && isOwner && onAddSection ? (
      <button
        className="btn secondary add-section-btn wall-add-section-btn"
        type="button"
        title="섹션 추가"
        aria-label="섹션 추가"
        onClick={onAddSection}
      >
        + 섹션
      </button>
    ) : null;

  // Search/filter misses keep the wall chrome; only a genuinely empty board
  // gets the onboarding panel. Section mode keeps its section chrome.
  if (
    !useSections &&
    shouldShowLayoutEmpty({ format: board.format, searchQuery, filteredCount: posts.length })
  ) {
    return (
      <div className="wall" style={wallStyle} ref={wallRef}>
        <LayoutEmpty
          title="월이 비어 있습니다"
          body={
            canWrite
              ? "첫 포스트를 올려 아이디어를 공유해 보세요."
              : "아직 등록된 포스트가 없습니다."
          }
          canWrite={canWrite}
          onAdd={() => onAdd()}
        />
        {addSectionBtn}
        {canWrite ? <PostFab onClick={() => onAdd()} /> : null}
      </div>
    );
  }

  return (
    <div className="wall" style={wallStyle} ref={wallRef}>
      <MultiSectionPostDnd
        sections={groups}
        canDrag={canDrag}
        canDragSections={Boolean(useSections && isOwner && onReorderSections && groups.length > 1)}
        orientation="vertical"
        sectionOrientation="vertical"
        nullSectionKey="all"
        onPlacements={async (placements) => {
          if (onReorderPosts) await onReorderPosts(placements);
        }}
        onReorderSections={onReorderSections}
        renderSection={(section, track, sectionDrag) => {
          const masonry = columnizeTrack(track, colCount);
          if (!useSections) return masonry;
          return (
            <section className="wall-section" data-section-id={section.id} key={section.id}>
              <div className="wall-section-head">
                <SectionHeadRow
                  section={section}
                  isOwner={isOwner}
                  nullKey="all"
                  onRenameSection={onRenameSection}
                  onDeleteSection={onDeleteSection}
                  sectionDrag={sectionDrag}
                  className="wall-section-head-row"
                />
                {canWrite ? (
                  <button
                    className="add-row-post-btn wall-section-add"
                    type="button"
                    title="포스트 추가"
                    aria-label={`${section.title || "섹션"}에 포스트 추가`}
                    onClick={() => onAdd(section.id)}
                  >
                    +
                  </button>
                ) : null}
              </div>
              {masonry}
            </section>
          );
        }}
        renderPost={(post, drag) =>
          renderPost(post, {
            dragHandleProps: drag?.listeners as React.HTMLAttributes<HTMLDivElement> | undefined,
          })
        }
      />
      {addSectionBtn}
      {canWrite ? <PostFab onClick={() => onAdd(firstSectionId)} /> : null}
    </div>
  );
}
