import { useEffect, useMemo, useRef, useState } from "react";
import { mentionQueryAtCaret } from "@shared/mentions";

type Props = {
  value: string;
  onChange: (v: string) => void;
  names: string[];
  rows?: number;
  placeholder?: string;
  className?: string;
  minHeight?: number;
};

export function MentionField({
  value,
  onChange,
  names,
  rows = 3,
  placeholder,
  className,
  minHeight = 72,
}: Props) {
  const [caret, setCaret] = useState(0);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const query = mentionQueryAtCaret(value, caret);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
  }, [value, minHeight]);
  const suggestions = useMemo(() => {
    if (query == null) return [];
    const q = query.toLowerCase();
    return names.filter((n) => n.toLowerCase().startsWith(q)).slice(0, 6);
  }, [names, query]);

  function pick(name: string) {
    const left = value.slice(0, caret);
    const at = left.lastIndexOf("@");
    if (at < 0) return;
    const next = `${value.slice(0, at)}@${name} ${value.slice(caret)}`;
    onChange(next);
  }

  return (
    <div className={`mention-field ${className || ""}`}>
      <textarea
        ref={areaRef}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart);
        }}
        onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
        onClick={(e) => setCaret(e.currentTarget.selectionStart)}
      />
      {suggestions.length ? (
        <ul className="mention-suggest">
          {suggestions.map((n) => (
            <li key={n}>
              <button type="button" onClick={() => pick(n)}>
                @{n}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
