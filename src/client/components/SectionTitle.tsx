import { FormEvent, useEffect, useRef, useState } from "react";
import { OverflowMenu } from "./OverflowMenu";

type Props = {
  title: string;
  canEdit: boolean;
  onRename: (title: string) => Promise<void> | void;
  onDelete?: () => Promise<void> | void;
};

export function SectionTitle({ title, canEdit, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(title);
  }, [title]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  async function save(e?: FormEvent) {
    e?.preventDefault();
    const next = value.trim();
    if (!next || next === title) {
      setValue(title);
      setEditing(false);
      return;
    }
    setBusy(true);
    try {
      await onRename(next);
      setEditing(false);
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit) {
    return <h2 className="section-title">{title}</h2>;
  }

  if (editing) {
    return (
      <form className="section-edit" onSubmit={save}>
        <input
          ref={inputRef}
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setValue(title);
              setEditing(false);
            }
          }}
          aria-label="섹션 이름"
        />
        <style>{`
          .section-edit { flex: 1; min-width: 0; }
          .section-edit input {
            width: 100%;
            border: 1px solid var(--accent);
            border-radius: 10px;
            padding: 0.4rem 0.6rem;
            font-family: var(--font);
            font-size: 1.05rem;
            font-weight: 600;
            line-height: 1.3;
            outline: none;
            background: white;
            box-shadow: var(--shadow-soft);
          }
        `}</style>
      </form>
    );
  }

  const items = [
    { label: "이름 수정", onClick: () => setEditing(true) },
    ...(onDelete
      ? [{ label: "삭제", onClick: () => void onDelete(), danger: true as const }]
      : []),
  ];

  return (
    <div className="section-title-row">
      <h2 className="section-title">{title}</h2>
      <OverflowMenu items={items} label="섹션 메뉴" />
      <style>{`
        .section-title-row {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          min-width: 0;
          flex: 1;
        }
        .section-title {
          margin: 0;
          font-size: 1.08rem;
          font-family: var(--font);
          line-height: 1.3;
          letter-spacing: -0.02em;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      `}</style>
    </div>
  );
}
