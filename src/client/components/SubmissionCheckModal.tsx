import { useEffect, useMemo, useState, type RefObject } from "react";
import type { Post } from "@shared/types";
import { normalizeAuthorName } from "@shared/utils";
import { writeClipboard } from "../lib/clipboard";
import {
  nameKey,
  parseRoster,
  readRoster,
  saveRoster,
} from "../lib/submissionRoster";
import { useModalChrome } from "../lib/useModalChrome";
import { Icon } from "./Icon";

type Props = {
  boardId: string;
  boardTitle: string;
  posts: Post[];
  onClose: () => void;
};

function postLabel(post: Post): string {
  return post.title.trim() || post.body.trim().split(/\r?\n/, 1)[0]?.slice(0, 60) || "내용 없는 포스트";
}

export function SubmissionCheckModal({ boardId, boardTitle, posts, onClose }: Props) {
  const [rosterText, setRosterText] = useState(() => readRoster(boardId));
  const [storageError, setStorageError] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const { containerRef } = useModalChrome({ onClose });

  useEffect(() => {
    setStorageError(!saveRoster(boardId, rosterText));
  }, [boardId, rosterText]);

  const roster = useMemo(() => parseRoster(rosterText), [rosterText]);
  const authorPosts = useMemo(() => {
    const map = new Map<string, { name: string; posts: Post[] }>();
    for (const post of posts) {
      if (post.status !== "published") continue;
      const name = normalizeAuthorName(post.authorName);
      const key = nameKey(name);
      const current = map.get(key);
      if (current) current.posts.push(post);
      else map.set(key, { name, posts: [post] });
    }
    return map;
  }, [posts]);

  const rosterKeys = useMemo(() => new Set(roster.map((entry) => entry.key)), [roster]);
  const rows = useMemo(
    () =>
      roster.map((entry) => ({
        ...entry,
        posts: authorPosts.get(entry.key)?.posts ?? [],
      })),
    [authorPosts, roster],
  );
  const submitted = rows.filter((row) => row.posts.length > 0);
  const missing = rows.filter((row) => row.posts.length === 0);
  const outsideRoster = [...authorPosts.entries()]
    .filter(([key]) => !rosterKeys.has(key))
    .map(([, value]) => value)
    .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const progress = roster.length ? Math.round((submitted.length / roster.length) * 100) : 0;

  async function copyMissing() {
    if (!missing.length) return;
    try {
      await writeClipboard(missing.map((row) => row.name).join("\n"));
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("error");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        ref={containerRef as RefObject<HTMLElement>}
        className="panel modal submission-modal form-stack"
        role="dialog"
        aria-modal="true"
        aria-labelledby="submission-check-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="submission-heading">
          <div>
            <h2 id="submission-check-title">제출 현황</h2>
            <p>{boardTitle}</p>
          </div>
          <button type="button" className="btn secondary submission-close" aria-label="닫기" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </header>

        <div className="field">
          <label htmlFor="submission-roster">학급 명단</label>
          <textarea
            id="submission-roster"
            rows={5}
            value={rosterText}
            onChange={(event) => setRosterText(event.target.value)}
            placeholder={"한 줄에 한 명씩 또는 쉼표로 구분해 입력하세요.\n예) 김민준, 이서연, 박도윤\n최하린"}
            aria-describedby="submission-roster-help"
          />
          <small id="submission-roster-help" className="hint">
            명단과 포스트 작성자 이름이 같으면 제출로 계산합니다. 이 브라우저에만 자동 저장됩니다.
          </small>
          {storageError ? (
            <small className="submission-storage-error" role="alert">
              브라우저 저장소를 쓸 수 없어 명단을 보관하지 못했습니다. 현재 화면에서는 계속 확인할 수 있습니다.
            </small>
          ) : null}
        </div>

        {roster.length ? (
          <>
            <div className="submission-summary" aria-label="제출 요약">
              <div>
                <strong>{submitted.length}</strong>
                <span>제출</span>
              </div>
              <div>
                <strong>{missing.length}</strong>
                <span>미제출</span>
              </div>
              <div>
                <strong>{roster.length}</strong>
                <span>전체</span>
              </div>
              <div className="submission-progress" aria-hidden="true">
                <span style={{ width: `${progress}%` }} />
              </div>
              <small>{progress}% 제출 · 게시된 포스트 기준</small>
            </div>

            <div className="submission-columns">
              <section className="submission-group" aria-labelledby="submission-missing-title">
                <div className="submission-group-heading">
                  <h3 id="submission-missing-title">미제출 {missing.length}명</h3>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={!missing.length}
                    onClick={() => void copyMissing()}
                  >
                    {copyState === "copied" ? "복사됨" : "미제출자 복사"}
                  </button>
                </div>
                {copyState === "error" ? (
                  <p className="submission-copy-error" role="alert">
                    복사하지 못했습니다. 이름을 직접 선택해 복사해 주세요.
                  </p>
                ) : null}
                {missing.length ? (
                  <ul className="submission-names missing">
                    {missing.map((row) => (
                      <li key={row.key}>{row.name}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="submission-empty">모두 제출했습니다.</p>
                )}
              </section>

              <section className="submission-group" aria-labelledby="submission-done-title">
                <h3 id="submission-done-title">제출 완료 {submitted.length}명</h3>
                {submitted.length ? (
                  <ul className="submission-names">
                    {submitted.map((row) => (
                      <li key={row.key}>
                        <strong>{row.name}</strong>
                        <span>
                          {row.posts.length > 1 ? `${row.posts.length}개 · ` : ""}
                          {postLabel(row.posts[0])}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="submission-empty">아직 제출한 학생이 없습니다.</p>
                )}
              </section>
            </div>

            {outsideRoster.length ? (
              <section className="submission-outside" aria-labelledby="submission-outside-title">
                <h3 id="submission-outside-title">명단 밖 작성자 {outsideRoster.length}명</h3>
                <p>이름이 다른 포스트가 있는지 확인해 보세요.</p>
                <ul>
                  {outsideRoster.map((author) => (
                    <li key={nameKey(author.name)}>
                      <strong>{author.name}</strong> · {author.posts.length}개
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        ) : (
          <p className="submission-empty">명단을 입력하면 제출한 학생과 아직 내지 않은 학생을 바로 나눠 보여 드립니다.</p>
        )}
      </section>
      <style>{`
        .submission-modal { width: min(720px, 100%); }
        .submission-heading { display: flex; justify-content: space-between; gap: 0.75rem; align-items: start; }
        .submission-heading p {
          margin: 0.2rem 0 0;
          color: var(--muted);
          font-size: var(--text-sm);
          line-height: 1.45;
          overflow-wrap: anywhere;
        }
        .submission-close.btn {
          flex: 0 0 auto; width: 2.5rem; height: 2.5rem; min-height: 2.5rem; padding: 0;
          display: inline-flex; align-items: center; justify-content: center; line-height: 1;
        }
        .submission-summary {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 0.5rem;
          padding: 0.8rem;
          border: 1px solid var(--border);
          border-radius: 12px;
          background: var(--box);
        }
        .submission-summary > div:not(.submission-progress) { display: grid; gap: 0.1rem; text-align: center; }
        .submission-summary strong { font-size: var(--text-lg); line-height: 1.2; color: var(--accent); }
        .submission-summary span { font-size: var(--text-xs); line-height: 1.25; color: var(--muted); }
        .submission-summary > small { grid-column: 1 / -1; color: var(--muted); font-size: var(--text-xs); }
        .submission-progress {
          grid-column: 1 / -1;
          height: 0.5rem;
          overflow: hidden;
          border-radius: 999px;
          background: var(--bg-deep);
        }
        .submission-progress span { display: block; height: 100%; border-radius: inherit; background: var(--accent); }
        .submission-columns { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
        .submission-group { min-width: 0; padding: 0.75rem; border: 1px solid var(--border); border-radius: 12px; }
        .submission-group h3, .submission-outside h3 { margin: 0; font-size: var(--text-base); line-height: 1.25; }
        .submission-group-heading { display: flex; align-items: center; justify-content: space-between; gap: 0.4rem; }
        .submission-group-heading .btn {
          min-height: var(--control-h-sm);
          padding: 0.35rem 0.6rem;
          font-size: var(--text-sm);
          line-height: 1.2;
        }
        .submission-names { list-style: none; padding: 0; margin: 0.65rem 0 0; display: grid; gap: 0.35rem; }
        .submission-names li { min-width: 0; padding: 0.45rem 0.55rem; border-radius: 8px; background: var(--bg); }
        .submission-names.missing li { color: var(--accent-2); font-weight: 650; }
        .submission-names li strong, .submission-names li span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .submission-names li strong { font-size: var(--text-base); line-height: 1.25; }
        .submission-names li span { margin-top: 0.15rem; color: var(--muted); font-size: var(--text-sm); font-weight: 400; line-height: 1.3; }
        .submission-empty { margin: 0.6rem 0 0; color: var(--muted); font-size: var(--text-base); line-height: 1.5; }
        .submission-copy-error, .submission-storage-error { color: var(--accent-2); font-size: var(--text-sm); }
        .submission-outside { padding: 0.75rem; border-radius: 12px; background: var(--bg); }
        .submission-outside p { margin: 0.25rem 0; color: var(--muted); font-size: var(--text-sm); }
        .submission-outside ul { margin: 0; padding-left: 1.2rem; line-height: 1.6; }
        @media (max-width: 560px) {
          .submission-columns { grid-template-columns: 1fr; }
          .submission-group-heading { align-items: flex-start; }
        }
      `}</style>
    </div>
  );
}