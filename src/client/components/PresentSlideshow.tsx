import { useEffect, useState, type ReactNode } from "react";
import type { Post } from "@shared/types";

type Props = {
  posts: Post[];
  renderSlide: (post: Post) => ReactNode;
  onClose: () => void;
  startId?: string;
};

export function PresentSlideshow({ posts, renderSlide, onClose, startId }: Props) {
  const start = Math.max(
    0,
    startId ? posts.findIndex((p) => p.id === startId) : 0,
  );
  const [index, setIndex] = useState(start < 0 ? 0 : start);
  const total = posts.length;
  const current = total ? posts[Math.min(index, total - 1)] : undefined;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'button, a, input, textarea, select, [contenteditable], [role="menu"], [role="menuitem"]',
        )
      ) {
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " ") {
        e.preventDefault();
        setIndex((i) => Math.min(total - 1, i + 1));
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, total]);

  return (
    <div
      className="present-stage"
      id="present-stage"
      role="dialog"
      aria-modal="true"
      aria-label="발표"
      tabIndex={-1}
    >
      <div className="present-top">
        <span className="present-count">
          {total ? `${Math.min(index, total - 1) + 1} / ${total}` : "0 / 0"}
        </span>
        <button type="button" className="btn" onClick={onClose}>
          발표 종료
        </button>
      </div>
      <div className="present-slide">
        {current ? (
          renderSlide(current)
        ) : (
          <p className="present-empty">보여줄 포스트가 없습니다.</p>
        )}
      </div>
      <div className="present-nav">
        <button
          type="button"
          className="btn secondary"
          disabled={index <= 0}
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
        >
          ← 이전
        </button>
        <div className="present-dots" aria-hidden>
          {posts.slice(0, 24).map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={`present-dot ${i === index ? "on" : ""}`}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
        <button
          type="button"
          className="btn secondary"
          disabled={index >= total - 1}
          onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}
        >
          다음 →
        </button>
      </div>
    </div>
  );
}
