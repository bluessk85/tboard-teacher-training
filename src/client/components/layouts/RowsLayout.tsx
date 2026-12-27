import { SectionHeadRow } from "../SectionHeadRow";
import { MultiSectionPostDnd } from "../dnd/MultiSectionPostDnd";
import { HorizontalScroll } from "../HorizontalScroll";
import { shouldShowLayoutEmpty } from "@shared/boardSearch";
import { groupPostsBySections } from "../../lib/postDnd";
import type { LayoutProps } from "./BoardLayout";
import { PostFab } from "../PostFab";
import { LayoutEmpty } from "./LayoutEmpty";
import "../../styles/format-flows.css";

type Props = LayoutProps & { sectionsEnabled?: boolean };

function HorizontalSectionsLayout({
  variant,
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
}: Props & { variant: "rows" | "timeline" }) {
  const isTimeline = variant === "timeline";
  const useSections = Boolean(sectionsEnabled && sections.length);
  const groups = useSections
    ? groupPostsBySections(sections, posts)
    : [{ id: "all", title: isTimeline ? "" : "행", posts }];
  const canAddSection = Boolean(
    isOwner && onAddSection && (variant === "rows" || sectionsEnabled),
  );
  const noun = isTimeline ? "구간" : "행";
  const addSectionBtn = canAddSection ? (
    <button
      className="add-row-btn"
      type="button"
      title={`${noun} 추가`}
      aria-label={`${noun} 추가`}
      onClick={onAddSection}
    >
      + {noun}
    </button>
  ) : null;

  function scrollBy(dx: number) {
    document.querySelectorAll<HTMLElement>(".timeline .line-wrap").forEach((node) => {
      node.scrollBy({ left: dx, behavior: "smooth" });
    });
  }

  // With sections present the row/timeline chrome already explains the board.
  // Without sections, only a genuinely empty board gets the onboarding panel;
  // search/filter misses keep the format chrome and the board-level notice.
  const showLayoutEmpty =
    !useSections &&
    shouldShowLayoutEmpty({ format: board.format, searchQuery, filteredCount: posts.length });

  if (showLayoutEmpty) {
    const empty = isTimeline
      ? {
          title: "타임라인이 비어 있습니다",
          body: canWrite
            ? "시간 순서에 맞춰 첫 포스트를 추가해 보세요."
            : "아직 등록된 포스트가 없습니다.",
        }
      : {
          title: "행이 비어 있습니다",
          body: canWrite
            ? "행에 첫 포스트를 추가해 보세요."
            : "아직 등록된 포스트가 없습니다.",
        };
    return (
      <div className={isTimeline ? "timeline" : "rows"}>
        <LayoutEmpty
          title={empty.title}
          body={empty.body}
          canWrite={canWrite}
          onAdd={() => onAdd()}
        />
        {addSectionBtn}
        {canWrite ? <PostFab onClick={() => onAdd()} /> : null}
      </div>
    );
  }

  return (
    <div className={isTimeline ? "timeline" : "rows"}>
      {isTimeline ? (
        <div className="nav">
          <button className="btn secondary" type="button" onClick={() => scrollBy(-320)}>
            ←
          </button>
          <button className="btn secondary" type="button" onClick={() => scrollBy(320)}>
            →
          </button>
        </div>
      ) : null}
      <MultiSectionPostDnd
        sections={groups}
        canDrag={Boolean(isOwner && onReorderPosts)}
        canDragSections={Boolean(isOwner && onReorderSections && groups.length > 1)}
        orientation="horizontal"
        sectionOrientation="vertical"
        nullSectionKey="all"
        onPlacements={async (placements) => {
          if (onReorderPosts) await onReorderPosts(placements);
        }}
        onReorderSections={onReorderSections}
        renderSection={(section, track, sectionDrag) =>
          isTimeline ? (
            <section key={section.id} className="tl-section" data-section-id={section.id}>
              <SectionHeadRow
                section={section}
                isOwner={isOwner}
                nullKey="all"
                onRenameSection={onRenameSection}
                onDeleteSection={onDeleteSection}
                sectionDrag={sectionDrag}
                className="tl-head"
              />
              <HorizontalScroll className="line-wrap">
                <div className="track">
                  <div className="line" />
                  {track}
                </div>
              </HorizontalScroll>
            </section>
          ) : (
            <section key={section.id} className="row-section" data-section-id={section.id}>
              <SectionHeadRow
                section={section}
                isOwner={isOwner}
                nullKey="all"
                onRenameSection={onRenameSection}
                onDeleteSection={onDeleteSection}
                sectionDrag={sectionDrag}
              />
              <HorizontalScroll className="row-track-wrap">{track}</HorizontalScroll>
            </section>
          )
        }
        renderPost={(post, drag) =>
          isTimeline ? (
            <div className="node">
              <div className="dot" />
              {renderPost(post, {
                dragHandleProps: drag?.listeners as React.HTMLAttributes<HTMLDivElement> | undefined,
              })}
              {canWrite ? (
                <button
                  className="timeline-insert-add"
                  type="button"
                  title="포스트 추가"
                  aria-label="포스트 추가"
                  onClick={() => {
                    const section = groups.find((group) =>
                      group.posts.some((item) => item.id === post.id),
                    );
                    onAdd(section && section.id !== "all" ? section.id : null);
                  }}
                >
                  +
                </button>
              ) : null}
            </div>
          ) : (
            <div className="row-item">
              {renderPost(post, {
                dragHandleProps: drag?.listeners as React.HTMLAttributes<HTMLDivElement> | undefined,
              })}
            </div>
          )
        }
        renderTrailer={
          canWrite
            ? (section) => (
                <button
                  className="add-row-post-btn"
                  type="button"
                  title="포스트 추가"
                  aria-label="포스트 추가"
                  onClick={() => onAdd(section.id === "all" ? null : section.id)}
                >
                  +
                </button>
              )
            : undefined
        }
      />
      {addSectionBtn}
      {canWrite ? <PostFab onClick={() => onAdd()} /> : null}
    </div>
  );
}

export function RowsLayout(props: Props) {
  return <HorizontalSectionsLayout variant="rows" {...props} />;
}

export function TimelineLayout(props: Props) {
  return <HorizontalSectionsLayout variant="timeline" {...props} />;
}
