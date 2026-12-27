type LayoutEmptyProps = {
  title: string;
  body: string;
  canWrite: boolean;
  onAdd?: () => void;
  ctaLabel?: string;
};

/** Soft empty panel for core board formats (Dashboard `panel empty` language). */
export function LayoutEmpty({
  title,
  body,
  canWrite,
  onAdd,
  ctaLabel = "글 쓰기",
}: LayoutEmptyProps) {
  return (
    <div className="panel empty layout-empty rise" role="status">
      <h2>{title}</h2>
      <p>{body}</p>
      {canWrite && onAdd ? (
        <button className="btn" type="button" onClick={onAdd}>
          {ctaLabel}
        </button>
      ) : null}
    </div>
  );
}
