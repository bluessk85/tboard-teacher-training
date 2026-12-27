import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { Post } from "@shared/types";
import { AUTHOR_NAME_MAX, normalizeAuthorName } from "@shared/utils";

type Props = {
  readonly post: Post;
  readonly canEdit: boolean;
  readonly onSave: (authorName: string) => void | Promise<unknown>;
};

export function TableAuthorCell({ post, canEdit, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(post.authorName);
  const inputRef = useRef<HTMLInputElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  const editingRef = useRef(false);
  const focusBtnRef = useRef(false);

  editingRef.current = editing;

  useEffect(() => {
    if (editingRef.current) return;
    setDraft(post.authorName);
  }, [post.authorName]);

  useEffect(() => {
    if (editing) {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.select();
      return;
    }
    if (!focusBtnRef.current) return;
    focusBtnRef.current = false;
    btnRef.current?.focus();
  }, [editing]);

  function startEdit(e: MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (!canEdit) return;
    busyRef.current = false;
    setDraft(post.authorName);
    setEditing(true);
  }

  async function commit() {
    if (busyRef.current) return;
    busyRef.current = true;
    focusBtnRef.current = true;
    setEditing(false);
    try {
      const next = normalizeAuthorName(draft);
      setDraft(next);
      if (next === post.authorName) return;
      await onSave(next);
    } catch (err) {
      setDraft(post.authorName);
      if (err instanceof Error) return;
      throw err;
    } finally {
      queueMicrotask(() => {
        busyRef.current = false;
      });
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.key === "Process") return;
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      busyRef.current = true;
      focusBtnRef.current = true;
      setDraft(post.authorName);
      setEditing(false);
      queueMicrotask(() => {
        busyRef.current = false;
      });
    }
  }

  if (!canEdit) {
    return <td>{post.authorName}</td>;
  }

  return (
    <td className="author-cell">
      {editing ? (
        <input
          ref={inputRef}
          className="author-input"
          value={draft}
          maxLength={AUTHOR_NAME_MAX}
          aria-label="작성자"
          autoComplete="nickname"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={onKeyDown}
        />
      ) : (
        <button
          ref={btnRef}
          type="button"
          className="author-edit"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={startEdit}
          aria-label={`작성자 ${post.authorName} — 수정`}
          title="작성자 수정"
        >
          {draft}
        </button>
      )}
    </td>
  );
}
