type Kind = "date" | "datetime-local";

type Props = {
  kind: Kind;
  value: string;
  onChange: (v: string) => void;
  emptyLabel: string;
  ariaLabel: string;
};

function display(kind: Kind, value: string): string {
  if (!value) return "";
  const d = new Date(kind === "date" ? `${value}T12:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  if (kind === "date") {
    return d.toLocaleDateString("ko-KR", { year: "numeric", month: "short", day: "numeric" });
  }
  return d.toLocaleString("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function DateChip({ kind, value, onChange, emptyLabel, ariaLabel }: Props) {
  const label = display(kind, value) || emptyLabel;
  return (
    <label className={`date-chip ${value ? "has-value" : "is-empty"}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="3" y="5" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="1.8" />
        <path d="M8 3v4M16 3v4M3 10h18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <span>{label}</span>
      <input
        type={kind}
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
      />
      {value ? (
        <button
          type="button"
          className="date-chip-clear"
          aria-label="지우기"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onChange("");
          }}
        >
          ×
        </button>
      ) : null}
    </label>
  );
}
