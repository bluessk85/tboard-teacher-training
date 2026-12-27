import { useRef } from "react";
import { SectionHeadRow } from "../SectionHeadRow";
import { MultiSectionPostDnd } from "../dnd/MultiSectionPostDnd";
import { groupPostsBySections } from "../../lib/postDnd";
import { useHorizontalWheelScroll } from "../../hooks/useHorizontalWheelScroll";
import type { LayoutProps } from "./BoardLayout";
import { PostFab } from "../PostFab";
import { InlineComposer } from "../InlineComposer";
import { Icon } from "../Icon";
import { LayoutEmpty } from "./LayoutEmpty";
import "../../styles/format-flows.css";

/** Padlet Columns: vertical section trays; post width ~280px standard */
export function ColumnsLayout({
  board,
  sections,
  posts,
  searchQuery = "",
  canWrite,
  isOwner,
  onAdd,
  onAddSection,
  onRenameSection,
  onDeleteSection,
  onReorderPosts,
  onReorderSections,
  renderPost,
  inlineCompose,
}: LayoutProps & { sectionsEnabled?: boolean }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  useHorizontalWheelScroll(scrollerRef);

  const dndSections = groupPostsBySections(sections, posts, {
    id: "default",
    title: "기본 칸",
  });
  const addColBtn =
    isOwner && onAddSection ? (
      <button
        className="add-col-btn"
        type="button"
        title="열 추가"
        aria-label="열 추가"
        onClick={onAddSection}
      >
        <Icon name="plus" size={18} />
      </button>
    ) : null;

  if (posts.length === 0 && sections.length === 0 && !searchQuery.trim()) {
    return (
      <div className="columns-shell">
        <div className="columns-layout h-scroll">
          <section className="col-tray">
            <div className="col-body">
              <LayoutEmpty
                title="칸이 비어 있습니다"
                body={
                  canWrite
                    ? "칸에 첫 포스트를 추가해 보세요."
                    : "아직 등록된 포스트가 없습니다."
                }
                canWrite={canWrite}
                onAdd={() => onAdd()}
              />
            </div>
          </section>
          {addColBtn}
        </div>
        {canWrite ? <PostFab onClick={() => onAdd()} /> : null}
      </div>
    );
  }

  function sectionIdOf(key: string): string | null {
    return key === "default" ? null : key;
  }

  function startCompose(key: string) {
    if (inlineCompose) inlineCompose.onStart(key);
    else onAdd(sectionIdOf(key));
    requestAnimationFrame(() => {
      scrollerRef.current
        ?.querySelector(`[data-section-id="${CSS.escape(key)}"]`)
        ?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    });
  }

  function jumpTo(key: string) {
    scrollerRef.current
      ?.querySelector(`[data-section-id="${CSS.escape(key)}"]`)
      ?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }

  return (
    <div className="columns-shell">
      {dndSections.length > 2 ? (
        <nav className={`columns-jump${dndSections.length <= 6 ? " compact-only" : ""}`} aria-label="칸으로 이동">
          {dndSections.map((section) => (
            <button
              key={section.id}
              type="button"
              className="columns-jump-item"
              onClick={() => jumpTo(section.id)}
            >
              {section.title || "섹션"}
            </button>
          ))}
        </nav>
      ) : null}
      <div className="columns-layout h-scroll" ref={scrollerRef} tabIndex={0} role="region" aria-label="가로로 스크롤하여 칸 보기">
        <MultiSectionPostDnd
          sections={dndSections}
          canDrag={Boolean(isOwner && onReorderPosts)}
          canDragSections={Boolean(isOwner && onReorderSections && sections.length > 1)}
          orientation="vertical"
          sectionOrientation="horizontal"
          nullSectionKey="default"
          onPlacements={async (placements) => {
            if (onReorderPosts) await onReorderPosts(placements);
          }}
          onReorderSections={onReorderSections}
          renderSection={(section, track, sectionDrag) => (
              <section className="col-tray" key={section.id} data-section-id={section.id}>
                <header className="col-head">
                  <SectionHeadRow
                    section={{ ...section, title: section.title || "섹션" }}
                    isOwner={Boolean(isOwner)}
                    nullKey="default"
                    onRenameSection={onRenameSection}
                    onDeleteSection={onDeleteSection}
                    sectionDrag={sectionDrag}
                    className="col-head-row"
                  />
                  {canWrite ? (
                    <button
                      className="col-add"
                      type="button"
                      title="포스트 추가"
                      aria-label="포스트 추가"
                      onClick={() => startCompose(section.id)}
                    >
                      <Icon name="plus" size={16} />
                    </button>
                  ) : null}
                </header>
                <div className="col-body" data-vscroll>
                  {canWrite && inlineCompose && inlineCompose.sectionKey === section.id ? (
                    <InlineComposer
                      boardSlug={inlineCompose.boardSlug}
                      authorName={inlineCompose.authorName}
                      onCancel={inlineCompose.onCancel}
                      onExpand={(draft) =>
                        inlineCompose.onExpand({
                          ...draft,
                          sectionId: sectionIdOf(section.id),
                        })
                      }
                      onSubmit={(payload) =>
                        inlineCompose.onSubmit({
                          ...payload,
                          sectionId: sectionIdOf(section.id),
                        })
                      }
                    />
                  ) : null}
                  {track}
                </div>
              </section>
            )}
          renderPost={(post, drag) =>
            renderPost(post, {
              dragHandleProps: drag?.listeners as React.HTMLAttributes<HTMLDivElement> | undefined,
            })
          }
          renderTrailer={
            canWrite
              ? (section) =>
                  section.posts.length === 0 && inlineCompose?.sectionKey !== section.id ? (
                    <button
                      type="button"
                      className="col-empty-add"
                      onClick={() => startCompose(section.id)}
                    >
                      포스트 추가
                    </button>
                  ) : null
              : undefined
          }
        />
        {addColBtn}
      </div>
      {canWrite ? (
        <PostFab
          onClick={() => {
            const open = inlineCompose?.sectionKey;
            const last = inlineCompose?.lastKey;
            const visible = (key: string | null | undefined): key is string =>
              Boolean(key && dndSections.some((s) => s.id === key));
            startCompose(
              (visible(open) ? open : null) ||
                (visible(last) ? last : null) ||
                dndSections[0]?.id ||
                "default",
            );
          }}
        />
      ) : null}
    </div>
  );
}
