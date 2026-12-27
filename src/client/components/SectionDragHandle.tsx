import { Icon } from "./Icon";

/** Visual drag handle for section reordering */
export function SectionDragHandle(props: React.HTMLAttributes<HTMLElement>) {
  return (
    <button
      type="button"
      className="section-drag-handle"
      title="드래그하여 섹션 이동"
      aria-label="섹션 이동"
      {...props}
    >
      <Icon name="grip" size={14} />
      <style>{`
        .section-drag-handle {
          display: inline-grid;
          place-items: center;
          width: 1.7rem;
          height: 1.7rem;
          border: none;
          border-radius: 8px;
          background: rgba(28, 25, 23, 0.05);
          color: rgba(28, 25, 23, 0.4);
          font-size: 0.72rem;
          letter-spacing: -0.06em;
          cursor: grab;
          flex-shrink: 0;
          line-height: 1;
          padding: 0;
        }
        .section-drag-handle:active { cursor: grabbing; }
        .section-drag-handle:hover {
          background: rgba(28, 25, 23, 0.09);
          color: rgba(28, 25, 23, 0.65);
        }
      `}</style>
    </button>
  );
}
