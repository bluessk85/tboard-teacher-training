import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Attachment } from "@shared/types";
import {
  formatBytes,
  isAudio,
  isImage,
  isOffice,
  isPdf,
  isTextFile,
  isVideo,
  mediaSrc,
} from "../lib/media";
import { Icon } from "./Icon";

const AttachmentOfficePreview = lazy(() => import("../office/OfficePreview").then(m => ({default:m.AttachmentOfficePreview})));
const supportedOffice = (name: string) => /\.(hwp|hwpx|docx|xlsx|pptx|odt)$/i.test(name);

type Props = {
  items: Attachment[];
  index: number;
  onClose: () => void;
  onIndexChange: (index: number) => void;
};

function FileStage({ item }: { item: Attachment }) {
  const src = mediaSrc(item);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const native = supportedOffice(item.name);

  useEffect(() => {
    if (isImage(item) || isVideo(item) || isAudio(item) || isOffice(item) || native) return;
    if (!isPdf(item) && !isTextFile(item)) return;
    let dead = false;
    let created: string | null = null;
    void (async () => {
      try {
        const res = await fetch(src);
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (!res.ok || ct.includes("application/json") || ct.includes("text/html")) {
          if (!dead) setError("파일을 열 수 없습니다. 다운로드해 주세요.");
          return;
        }
        if (isTextFile(item)) {
          const raw = await res.text();
          if (!dead) setText(raw.slice(0, 80_000));
          return;
        }
        const blob = await res.blob();
        created = URL.createObjectURL(blob);
        if (!dead) setObjectUrl(created);
      } catch {
        if (!dead) setError("파일을 열 수 없습니다. 다운로드해 주세요.");
      }
    })();
    return () => {
      dead = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [item, src, native]);

  if (isImage(item)) return <img src={src} alt={item.name} />;
  if (isVideo(item)) return <video key={src} src={src} controls autoPlay playsInline />;
  if (isAudio(item)) {
    return (
      <div className="pmv-audio">
        <div className="pmv-audio-icon">🎵</div>
        <p>{item.name}</p>
        <audio key={src} src={src} controls autoPlay />
      </div>
    );
  }
  if (native) return <Suspense fallback={<p className="pmv-loading">문서 불러오는 중…</p>}><AttachmentOfficePreview name={item.name} src={src}/></Suspense>;
  if (isOffice(item)) {
    return (
      <div className="pmv-file">
        <div className="pmv-file-icon">📎</div>
        <p>{item.name}</p>
        <p className="muted">이 파일은 브라우저에서 바로 열면 코드처럼 보입니다. 다운로드해서 여세요.</p>
        <a className="btn" href={mediaSrc(item, true)} download={item.name}>
          파일 다운로드
        </a>
      </div>
    );
  }
  if (error) {
    return (
      <div className="pmv-file">
        <div className="pmv-file-icon">📎</div>
        <p>{item.name}</p>
        <p className="muted">{error}</p>
        <a className="btn" href={mediaSrc(item, true)} download={item.name}>
          파일 다운로드
        </a>
      </div>
    );
  }
  if (isPdf(item) && objectUrl) {
    return <iframe title={item.name} src={objectUrl} />;
  }
  if (isTextFile(item) && text != null) {
    return (
      <pre className="pmv-text" tabIndex={0}>
        {text}
      </pre>
    );
  }
  if (isPdf(item) || isTextFile(item)) {
    return <p className="pmv-loading">불러오는 중…</p>;
  }
  return (
    <div className="pmv-file">
      <div className="pmv-file-icon">📎</div>
      <p>{item.name}</p>
      <p className="muted">{formatBytes(item.size) || item.type}</p>
      <a className="btn" href={mediaSrc(item, true)} download={item.name}>
        파일 다운로드
      </a>
    </div>
  );
}

export function MediaViewer({ items, index, onClose, onIndexChange }: Props) {
  const current = items[index];
  const navigate = useNavigate();
  const {isOwner} = useAuth();
  const hasPrev = index > 0;
  const hasNext = index < items.length - 1;
  const title = useMemo(() => current?.name || "미디어", [current]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && hasPrev) onIndexChange(index - 1);
      if (e.key === "ArrowRight" && hasNext) onIndexChange(index + 1);
    }
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [hasNext, hasPrev, index, onClose, onIndexChange]);

  if (!current || typeof document === "undefined") return null;
  const src = mediaSrc(current);

  return createPortal(
    <div
      className="tboard-media-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div className="pmv-chrome" onClick={(e) => e.stopPropagation()}>
        <div className="pmv-top">
          <div className="pmv-meta">
            <strong title={current.name}>{current.name}</strong>
            <span>
              {current.type}
              {current.size ? ` · ${formatBytes(current.size)}` : ""}
              {items.length > 1 ? ` · ${index + 1}/${items.length}` : ""}
            </span>
          </div>
          <div className="pmv-actions">
            {isOwner && /\.(hwp|hwpx)$/i.test(current.name) && <button type="button" className="btn secondary" onClick={()=>{onClose();navigate("/office/hwp",{state:{name:current.name,src:mediaSrc(current)}});}}>한글 편집</button>}
            <a className="btn secondary" href={mediaSrc(current, true)} download={current.name}>
              다운로드
            </a>
            <a
              className="btn secondary"
              href={
                isOffice(current) || supportedOffice(current.name) ? mediaSrc(current, true) : src
              }
              target="_blank"
              rel="noreferrer"
            >
              새 탭
            </a>
            <button className="btn" type="button" onClick={onClose}>
              닫기
            </button>
          </div>
        </div>

        <div className="pmv-stage">
          {hasPrev ? (
            <button
              type="button"
              className="pmv-nav prev"
              aria-label="이전"
              onClick={() => onIndexChange(index - 1)}
            >
              <Icon name="chevronLeft" size={22} />
            </button>
          ) : null}

          <div className="pmv-content">
            <FileStage item={current} />
          </div>

          {hasNext ? (
            <button
              type="button"
              className="pmv-nav next"
              aria-label="다음"
              onClick={() => onIndexChange(index + 1)}
            >
              <Icon name="chevronRight" size={22} />
            </button>
          ) : null}
        </div>
      </div>

      <style>{`
        .tboard-media-viewer {
          position: fixed;
          inset: 0;
          z-index: 9999;
          background: rgba(12, 10, 9, 0.88);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 1rem;
          box-sizing: border-box;
        }
        .pmv-chrome {
          width: min(1100px, 100%);
          height: min(92vh, 920px);
          display: grid;
          grid-template-rows: auto minmax(0, 1fr);
          gap: 0.75rem;
        }
        .pmv-top {
          display: flex;
          justify-content: space-between;
          gap: 0.75rem;
          flex-wrap: wrap;
          color: #fff;
          align-items: center;
        }
        .pmv-meta {
          display: grid;
          gap: 0.15rem;
          min-width: 0;
          flex: 1;
        }
        .pmv-meta strong {
          font-size: 1rem;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pmv-meta span { font-size: 0.8rem; opacity: 0.75; }
        .pmv-actions { display: flex; gap: 0.3rem; flex-wrap: wrap; align-items: center; }
        .pmv-actions a { text-decoration: none; }
        .pmv-actions .btn {
          padding: 0.32rem 0.7rem;
          font-size: 0.8rem;
          font-weight: 600;
          min-height: var(--control-h-sm);
          box-shadow: none;
        }
        .pmv-actions .btn:hover {
          transform: none;
          box-shadow: none;
        }
        .pmv-actions .btn:focus-visible {
          box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.45);
        }
        .pmv-stage {
          position: relative;
          min-height: 0;
          background: rgba(255,255,255,0.04);
          border: 1px solid rgba(255,255,255,0.12);
          border-radius: 16px;
          overflow: hidden;
        }
        .pmv-content {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0.75rem;
          box-sizing: border-box;
        }
        .pmv-content img {
          max-width: 100%;
          max-height: 100%;
          width: auto;
          height: auto;
          object-fit: contain;
          border-radius: 8px;
        }
        .pmv-content video {
          max-width: 100%;
          max-height: 100%;
          border-radius: 8px;
          background: #000;
        }
        .pmv-content iframe {
          width: 100%;
          height: 100%;
          border: 0;
          border-radius: 8px;
          background: #fff;
        }
        .pmv-audio, .pmv-file {
          text-align: center;
          color: #fff;
          display: grid;
          gap: 0.75rem;
          justify-items: center;
          padding: 1.5rem;
        }
        .pmv-audio-icon, .pmv-file-icon { font-size: 3rem; }
        .pmv-audio audio { width: min(420px, 90vw); }
        .pmv-file .muted { opacity: 0.7; margin: 0; max-width: 28rem; line-height: 1.5; }
        .pmv-loading { color: #fff; margin: 0; }
        .pmv-text {
          margin: 0;
          width: 100%;
          height: 100%;
          overflow: auto;
          padding: 1.25rem 1.4rem;
          background: #fffefb;
          color: #1c1917;
          font: 0.95rem/1.6 "DM Sans", system-ui, sans-serif;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          border-radius: 8px;
          box-sizing: border-box;
        }
        .pmv-nav {
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          width: 44px;
          height: 44px;
          border-radius: 999px;
          border: none;
          background: rgba(255,255,255,0.95);
          color: #1c1917;
          font-size: 1.6rem;
          cursor: pointer;
          z-index: 2;
          box-shadow: 0 8px 24px rgba(0,0,0,0.25);
        }
        .pmv-nav.prev { left: 0.75rem; }
        .pmv-nav.next { right: 0.75rem; }
      `}</style>
    </div>,
    document.body,
  );
}
