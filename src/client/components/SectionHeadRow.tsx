import { SectionTitle } from "./SectionTitle";
import { SectionDragHandle } from "./SectionDragHandle";
import { useCollapsedSections } from "../lib/collapsedSections";

type Props = {
  section: { id: string; title: string };
  isOwner: boolean;
  nullKey: string;
  onRenameSection?: (sectionId: string, title: string) => Promise<void> | void;
  onDeleteSection?: (sectionId: string) => Promise<void> | void;
  sectionDrag?: { handleProps: React.HTMLAttributes<HTMLElement> };
  className?: string;
};

export function SectionHeadRow({
  section,
  isOwner,
  nullKey,
  onRenameSection,
  onDeleteSection,
  sectionDrag,
  className = "sec-head-row",
}: Props) {
  if (!section.title) return null;
  const canEdit = Boolean(isOwner && onRenameSection && section.id !== nullKey);
  const { collapsed, toggle } = useCollapsedSections();
  const isCollapsed = collapsed.has(section.id);
  const rowClass =
    className === "sec-head-row" || className.startsWith("sec-head-row ")
      ? className
      : `sec-head-row ${className}`;
  return (
    <div className={rowClass}>
      {section.id !== nullKey ? (
        <button
          type="button"
          className="sec-collapse"
          aria-expanded={!isCollapsed}
          title={isCollapsed ? "섹션 펼치기" : "섹션 접기"}
          onClick={() => toggle(section.id)}
        >
          {isCollapsed ? "▸" : "▾"}
        </button>
      ) : null}

      {sectionDrag ? <SectionDragHandle {...sectionDrag.handleProps} /> : null}
      <SectionTitle
        title={section.title}
        canEdit={canEdit}
        onRename={async (title) => {
          if (onRenameSection) await onRenameSection(section.id, title);
        }}
        onDelete={
          canEdit && onDeleteSection ? async () => onDeleteSection(section.id) : undefined
        }
      />
    </div>
  );
}
