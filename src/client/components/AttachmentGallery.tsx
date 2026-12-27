import { useMemo, useState } from "react";
import type { Attachment } from "@shared/types";
import { POLL_ATTACHMENT_TYPE } from "@shared/types";
import {
  fileIcon,
  formatBytes,
  isAudio,
  isImage,
  isLinkAttachment,
  isOffice,
  isPdf,
  isVideo,
  mediaSrc,
} from "../lib/media";
import { parseMediaEmbed } from "@shared/mediaEmbed";
import { MediaViewer } from "./MediaViewer";
import { OgLinkCard } from "./OgLinkCard";
import { MediaEmbedFrame } from "./MediaEmbed";

type Props = {
  attachments: Attachment[];
  compact?: boolean;
  /** Full-bleed lead media at the top of a post card. */
  hero?: boolean;
};

export function AttachmentGallery({ attachments, compact, hero }: Props) {
  const mediaItems = useMemo(
    () =>
      attachments.filter(
        (a) => !isLinkAttachment(a) && a.type !== POLL_ATTACHMENT_TYPE,
      ),
    [attachments],
  );
  const links = useMemo(
    () => attachments.filter((a) => isLinkAttachment(a)),
    [attachments],
  );
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  if (!mediaItems.length && !links.length) return null;

  return (
    <>
      <div className={`att-gallery ${compact ? "compact" : ""} ${hero ? "hero" : ""}`}>
        {links.map((a) => {
          const href = (a.preview?.url || a.url || "").trim();
          const embed = href ? parseMediaEmbed(href) : null;
          if (embed) {
            return (
              <div key={a.key} className="og-card og-card-embed">
                <MediaEmbedFrame embed={embed} />
              </div>
            );
          }
          return <OgLinkCard key={a.key} attachment={a} />;
        })}

        {mediaItems.map((a, i) => {
          if (isImage(a)) {
            return (
              <button
                key={a.key}
                type="button"
                className="att-thumb image"
                onClick={(e) => {
                  e.stopPropagation();
                  setViewerIndex(i);
                }}
              >
                <img src={mediaSrc(a)} alt={a.name} loading="lazy" />
                <span className="att-hint">클릭하여 확대</span>
              </button>
            );
          }
          if (isVideo(a)) {
            return (
              <button
                key={a.key}
                type="button"
                className="att-thumb video"
                onClick={(e) => {
                  e.stopPropagation();
                  setViewerIndex(i);
                }}
              >
                <video src={mediaSrc(a)} muted preload="metadata" playsInline />
                <span className="play-badge">▶ 재생</span>
              </button>
            );
          }
          if (isAudio(a)) {
            return (
              <button
                key={a.key}
                type="button"
                className="att-file audio"
                onClick={(e) => {
                  e.stopPropagation();
                  setViewerIndex(i);
                }}
              >
                <span className="ico">{fileIcon(a)}</span>
                <span className="info">
                  <strong>{a.name}</strong>
                  <small>{formatBytes(a.size) || "오디오"} · 클릭하여 재생</small>
                </span>
              </button>
            );
          }
          return (
            <button
              key={a.key}
              type="button"
              className={`att-file ${isPdf(a) ? "pdf" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                setViewerIndex(i);
              }}
            >
              <span className="ico">{fileIcon(a)}</span>
              <span className="info">
                <strong>{a.name}</strong>
                <small>
                  {formatBytes(a.size) || a.type || "파일"} ·{" "}
                  {isPdf(a) || isOffice(a) ? "클릭하여 보기" : "클릭하여 다운로드"}
                </small>
              </span>
            </button>
          );
        })}
      </div>

      {viewerIndex != null ? (
        <MediaViewer
          items={mediaItems}
          index={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onIndexChange={setViewerIndex}
        />
      ) : null}

      <style>{`
        .att-gallery { display: grid; gap: 0.55rem; margin-top: 0.7rem; }
        .att-thumb {
          position: relative; border: none; padding: 0; cursor: zoom-in;
          border-radius: 12px; overflow: hidden; background: rgba(28,25,23,0.06);
          display: block; width: 100%; text-align: left;
        }
        .att-thumb img, .att-thumb video {
          width: 100%; display: block; max-height: 260px; object-fit: cover;
        }
        .att-gallery.hero .att-thumb img,
        .att-gallery.hero .att-thumb video { max-height: 240px; }
        .att-gallery.hero .og-card-embed .media-embed { border-radius: 0; }
        .att-gallery.compact .att-thumb img,
        .att-gallery.compact .att-thumb video { max-height: 160px; }
        .att-hint, .play-badge {
          position: absolute; left: 0.5rem; bottom: 0.5rem;
          background: rgba(12,10,9,0.7); color: white;
          font-size: 0.7rem; font-weight: 700;
          border-radius: 999px; padding: 0.2rem 0.55rem;
          opacity: 0; transition: opacity 0.15s ease;
        }
        .att-thumb:hover .att-hint,
        .att-thumb:hover .play-badge,
        .att-thumb:focus-visible .att-hint,
        .att-thumb:focus-visible .play-badge { opacity: 1; }
        .play-badge { opacity: 0.95; }
        .att-file {
          display: flex; gap: 0.55rem; align-items: center; width: 100%;
          border: 1px solid rgba(28,25,23,0.1); background: rgba(255,255,255,0.7);
          border-radius: 12px; padding: 0.55rem 0.65rem; cursor: pointer; text-align: left;
        }
        .att-file:hover { border-color: var(--accent); }
        .att-file .ico { font-size: 1.25rem; }
        .att-file .info { display: grid; gap: 0.1rem; min-width: 0; }
        .att-file strong {
          font-size: 0.86rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        }
        .att-file small { color: var(--muted); font-size: 0.72rem; }
        .og-card {
          display: grid;
          grid-template-columns: 1fr;
          gap: 0.55rem;
          text-decoration: none;
          border: 1px solid rgba(28,25,23,0.1);
          border-radius: 12px;
          overflow: hidden;
          background: rgba(255,255,255,0.65);
          color: inherit;
        }
        .og-card.og-has-thumb {
          grid-template-columns: 84px 1fr;
        }
        .og-card:has(img):not(.og-card-embed) {
          grid-template-columns: 84px 1fr;
        }
        .og-card.og-card-embed { grid-template-columns: 1fr; }
        .att-gallery.hero .og-card:has(img):not(.og-card-embed) {
          grid-template-columns: 1fr;
        }
        .att-gallery.hero .og-card img { width: 100%; height: 160px; }
        .og-card img { width: 84px; height: 72px; object-fit: cover; margin: 0; }
        .og-card.og-photo {
          display: block;
          grid-template-columns: 1fr;
        }
        .og-card.og-photo img {
          width: 100%;
          height: auto;
          max-height: 240px;
          object-fit: cover;
        }
        .og-card.og-compact {
          grid-template-columns: 1fr;
        }
        .og-card.og-compact .og-body {
          padding: 0.5rem 0.75rem;
          gap: 0.12rem;
        }
        .media-embed {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          background: #111;
        }
        .media-embed iframe {
          position: absolute; inset: 0; width: 100%; height: 100%; border: 0;
        }
        .media-embed-spotify {
          aspect-ratio: auto;
          height: 80px;
        }
        .og-body {
          display: flex;
          flex-direction: column;
          gap: 0.4rem;
          padding: 0.6rem 0.75rem;
          min-width: 0;
          justify-content: center;
        }
        .og-card.og-has-thumb .og-body {
          padding-left: 0;
        }
        .og-youtube {
          display: block;
          position: relative;
          aspect-ratio: 16 / 9;
          padding: 0;
          background: var(--ink);
        }
        .og-youtube iframe {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          border: 0;
        }
        .og-body strong {
          font-size: 0.86rem;
          line-height: 1.35;
          letter-spacing: -0.01em;
        }
        .og-body em {
          font-style: normal; font-size: 0.75rem; color: rgba(28,25,23,0.6);
          line-height: 1.4;
          display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
        }
        .og-body small {
          font-size: 0.7rem;
          line-height: 1.4;
          letter-spacing: 0.01em;
          color: var(--accent);
          overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        }
      `}</style>
    </>
  );
}
