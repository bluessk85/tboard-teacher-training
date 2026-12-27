import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { Attachment } from "@shared/types";
import { LINK_PREVIEW_TYPE } from "@shared/attachments";
import { extractHttpUrls, isUsablePreviewTitle, linkCardTitle } from "@shared/urlMedia";
import { api } from "../lib/api";
import { formatBytes } from "../lib/media";
import { compressImageForUpload } from "../lib/compressImage";
import { imageFilesFromPasteData } from "../lib/clipboardImages";

type Draft = { title: string; body: string; attachments: Attachment[]; authorName: string };

type Props = {
  boardSlug: string;
  initial?: { title?: string; body?: string; attachments?: Attachment[] };
  authorName?: string;
  submitLabel?: string;
  onCancel: () => void;
  onExpand: (draft: Draft) => void;
  onSubmit: (payload: Draft) => Promise<void>;
};

export function InlineComposer({
  boardSlug,
  initial,
  authorName: authorStart = "",
  submitLabel,
  onCancel,
  onExpand,
  onSubmit,
}: Props) {
  const isEdit = Boolean(initial);
  const [title, setTitle] = useState(initial?.title || "");
  const [body, setBody] = useState(initial?.body || "");
  const [authorName, setAuthorName] = useState(authorStart);
  const [attachments, setAttachments] = useState<Attachment[]>(() => initial?.attachments || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const canPost = isEdit || Boolean(title.trim() || body.trim() || attachments.length);
  const actionLabel = submitLabel || (isEdit ? "저장" : "글 올리기");

  async function attachFiles(list: FileList | File[]) {
    const selected = [...list];
    if (!selected.length) return;
    setError("");
    setBusy(true);
    try {
      for (const raw of selected) {
        if (raw.size > 25 * 1024 * 1024) throw new Error(`${raw.name}: 최대 25MB`);
        const file = await compressImageForUpload(raw);
        const uploaded = await api.uploadMedia(file, boardSlug);
        setAttachments((prev) => [
          ...prev,
          {
            key: uploaded.key,
            name: uploaded.name,
            type: uploaded.type || file.type || "application/octet-stream",
            size: uploaded.size,
            url: uploaded.url,
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "업로드 실패");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function publish() {
    if (!canPost || busy) return;
    setBusy(true);
    setError("");
    try {
      let next = attachments;
      const found = extractHttpUrls(body)[0];
      if (found && !next.some((a) => a.type === LINK_PREVIEW_TYPE)) {
        try {
          const { preview } = await api.linkPreview(found);
          next = [
            ...next.filter((a) => a.type !== LINK_PREVIEW_TYPE),
            {
              key: `link:${preview.url}`,
              name: linkCardTitle(preview.url, preview),
              type: LINK_PREVIEW_TYPE,
              size: 0,
              url: preview.url,
              preview,
            },
          ];
          if (!title.trim() && isUsablePreviewTitle(preview.title, preview.url)) {
            setTitle(preview.title);
          }
        } catch {
          // keep the typed URL in the body
        }
      }
      let nextTitle = title.trim();
      if (!nextTitle && found) {
        const linkName = next.find((a) => a.type === LINK_PREVIEW_TYPE)?.name || "";
        if (isUsablePreviewTitle(linkName, found)) nextTitle = linkName;
      }
      await onSubmit({
        title: nextTitle,
        body: body.trim(),
        attachments: next,
        authorName,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "저장 실패");
      setBusy(false);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
      return;
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void publish();
    }
  }

  function onFormSubmit(e: FormEvent) {
    e.preventDefault();
    void publish();
  }

  function onPaste(e: ClipboardEvent<HTMLFormElement>) {
    const images = imageFilesFromPasteData(e.clipboardData);
    if (!images.length) return;
    // Keep text paste native; image paste uses the same upload flow as 파일.
    e.preventDefault();
    if (busy) return;
    void attachFiles(images);
  }

  return (
    <form
      className="inline-composer"
      onSubmit={onFormSubmit}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onPointerDown={(e) => e.stopPropagation()}
      aria-label={isEdit ? "글 수정" : "빠른 글 쓰기"}
    >
      <input
        ref={titleRef}
        className="inline-title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="제목"
        aria-label="제목"
        disabled={busy}
      />
      <textarea
        className="inline-body"
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="본문이나 링크를 바로 적으세요"
        aria-label="본문"
        disabled={busy}
      />
      {attachments.length ? (
        <ul className="inline-atts">
          {attachments.map((a) => (
            <li key={a.key}>
              <span>{a.name}</span>
              {a.size ? <span className="muted">{formatBytes(a.size)}</span> : null}
              <button
                type="button"
                className="linkish"
                onClick={() => setAttachments((prev) => prev.filter((x) => x.key !== a.key))}
              >
                빼기
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="inline-error" role="alert">{error}</p> : null}
      <div className="inline-foot">
        <input
          ref={fileRef}
          type="file"
          hidden
          multiple
          onChange={(e) => {
            if (e.target.files) void attachFiles(e.target.files);
          }}
        />
        <button
          type="button"
          className="linkish"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
        >
          파일
        </button>
        <button
          type="button"
          className="linkish"
          onClick={() => onExpand({ title, body, attachments, authorName })}
          disabled={busy}
        >
          자세히
        </button>
        <input
          className="inline-author"
          value={authorName}
          onChange={(e) => setAuthorName(e.target.value)}
          placeholder="이름"
          aria-label="표시 이름"
          autoComplete="nickname"
          disabled={busy}
        />
        <span className="inline-spacer" />
        <button type="button" className="linkish" onClick={onCancel} disabled={busy}>
          취소
        </button>
        <button className="btn" type="submit" disabled={busy || !canPost}>
          {busy ? (isEdit ? "저장 중" : "올리는 중") : actionLabel}
        </button>
      </div>
      <style>{`
        .inline-composer {
          display: grid;
          gap: 0.45rem;
          padding: 0.85rem 0.9rem 0.75rem;
          border-radius: 16px;
          background: #fff;
          border: 1px solid var(--accent);
          box-shadow: 0 10px 28px rgba(28,25,23,0.14);
        }
        .inline-title, .inline-body {
          width: 100%;
          border: none;
          background: transparent;
          font: inherit;
          color: var(--ink);
          padding: 0;
        }
        .inline-title {
          font-size: var(--text-lg);
          font-weight: 700;
          line-height: 1.3;
          letter-spacing: -0.02em;
        }
        .inline-body {
          resize: vertical;
          min-height: 4.2rem;
          line-height: 1.5;
          font-size: var(--text-base);
        }
        .inline-title:focus, .inline-body:focus { outline: none; }
        .inline-atts {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          gap: 0.25rem;
          font-size: var(--text-xs);
          line-height: 1.35;
        }
        .inline-atts li {
          display: flex;
          gap: 0.4rem;
          align-items: center;
          min-width: 0;
        }
        .inline-atts li span:first-child {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .inline-error { margin: 0; color: var(--accent-2); font-size: var(--text-sm); line-height: 1.35; }
        .inline-foot {
          display: flex;
          flex-wrap: wrap;
          gap: 0.25rem;
          align-items: center;
        }
        .inline-spacer { flex: 1; }
        .inline-foot .btn {
          height: var(--control-h-sm);
          min-height: var(--control-h-sm);
          padding: 0 0.85rem;
          font-size: var(--text-sm);
          line-height: 1.2;
          white-space: nowrap;
        }
        .inline-composer .linkish {
          min-height: var(--control-h-sm);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          background: none;
          border: none;
          cursor: pointer;
          font-family: inherit;
          font-size: var(--text-sm);
          font-weight: 650;
          line-height: 1.2;
          white-space: nowrap;
          color: var(--muted);
          padding: 0 0.45rem;
          border-radius: 8px;
        }
        .inline-composer .linkish:hover { background: rgba(28,25,23,0.05); color: var(--ink); }
        @media (pointer: coarse) {
          .inline-foot .btn, .inline-foot .linkish, .inline-foot .inline-author { min-height: var(--control-h); }
        }
        .inline-author {
          width: 6.5rem;
          min-width: 4.5rem;
          height: var(--control-h-sm);
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 0 0.45rem;
          font: inherit;
          font-size: var(--text-sm);
          font-weight: 650;
          line-height: 1.2;
          color: var(--ink);
          background: #fff;
        }
        .inline-author:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
      `}</style>
    </form>
  );
}
