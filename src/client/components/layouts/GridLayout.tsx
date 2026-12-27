import { SectionHeadRow } from "../SectionHeadRow";
import { MultiSectionPostDnd } from "../dnd/MultiSectionPostDnd";
import { shouldShowLayoutEmpty } from "@shared/boardSearch";
import { groupPostsBySections } from "../../lib/postDnd";
import type { LayoutProps } from "./BoardLayout";
import { PostFab } from "../PostFab";
import { LayoutEmpty } from "./LayoutEmpty";
import "../../styles/format-flows.css";

type Props = LayoutProps & { sectionsEnabled?: boolean };

function VerticalSectionsLayout({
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
}: Props & { variant: "grid" | "stream" }) {
  const isStream = variant === "stream";
  const useSections = Boolean(sectionsEnabled && sections.length);
  const groups = useSections
    ? groupPostsBySections(sections, posts)
    : [{ id: "all", title: "", posts }];
  const canAddSection = Boolean(isOwner && onAddSection && sectionsEnabled);
  const addSectionBtn = canAddSection ? (
    <button
      className="btn secondary add-section-btn"
      type="button"
      title="섹션 추가"
      aria-label="섹션 추가"
      onClick={onAddSection}
    >
      + 섹션
    </button>
  ) : null;

  const showLayoutEmpty =
    !useSections &&
    shouldShowLayoutEmpty({ format: board.format, searchQuery, filteredCount: posts.length });

  if (showLayoutEmpty) {
    const empty = isStream
      ? {
          title: "스트림이 비어 있습니다",
          body: canWrite
            ? "피드에 첫 포스트를 남겨 보세요."
            : "아직 등록된 포스트가 없습니다.",
        }
      : {
          title: "격자가 비어 있습니다",
          body: canWrite
            ? "격자 칸에 첫 카드를 올려 보세요."
            : "아직 등록된 포스트가 없습니다.",
        };
    const firstSectionId = groups[0]?.id === "all" ? null : groups[0]?.id;
    return (
      <div className={isStream ? "stream" : "grid-layout"}>
        <LayoutEmpty
          title={empty.title}
          body={empty.body}
          canWrite={canWrite}
          onAdd={() => onAdd(isStream ? undefined : firstSectionId)}
        />
        {addSectionBtn}
        {canWrite ? <PostFab onClick={() => onAdd(isStream ? undefined : firstSectionId)} /> : null}
      </div>
    );
  }

  return (
    <div className={isStream ? "stream" : "grid-layout"}>
      <MultiSectionPostDnd
        sections={groups}
        canDrag={Boolean(isOwner && onReorderPosts)}
        canDragSections={Boolean(isOwner && onReorderSections && groups.length > 1)}
        orientation="vertical"
        sectionOrientation="vertical"
        nullSectionKey="all"
        onPlacements={async (placements) => {
          if (onReorderPosts) await onReorderPosts(placements);
        }}
        onReorderSections={onReorderSections}
        renderSection={(section, track, sectionDrag) => (
          <section
            key={section.id}
            className={isStream ? undefined : "grid-section"}
            data-section-id={section.id}
          >
            <div className="section-head-action">
              <SectionHeadRow
                section={section}
                isOwner={isOwner}
                nullKey="all"
                onRenameSection={onRenameSection}
                onDeleteSection={onDeleteSection}
                sectionDrag={sectionDrag}
                className={isStream ? "stream-head" : "sec-head-row"}
              />
              {useSections && canWrite ? (
                <button
                  className="format-section-add"
                  type="button"
                  title="포스트 추가"
                  aria-label={`${section.title || "섹션"}에 포스트 추가`}
                  onClick={() => onAdd(section.id === "all" ? null : section.id)}
                >
                  +
                </button>
              ) : null}
            </div>
            {track}
          </section>
        )}
        renderPost={(post, drag) =>
          renderPost(post, {
            dragHandleProps: drag?.listeners as React.HTMLAttributes<HTMLDivElement> | undefined,
          })
        }
      />
      {canWrite ? (
        <PostFab
          onClick={() =>
            onAdd(isStream ? undefined : groups[0]?.id === "all" ? null : groups[0]?.id)
          }
        />
      ) : null}
      {addSectionBtn}
    </div>
  );
}

export function GridLayout(props: Props) {
  return <VerticalSectionsLayout variant="grid" {...props} />;
}

export function StreamLayout(props: Props) {
  return <VerticalSectionsLayout variant="stream" {...props} />;
}
