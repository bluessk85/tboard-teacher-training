import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { POLL_ATTACHMENT_TYPE, type Board, type Post, type Section } from "@shared/types";
import { sectionsEnabledForFormat, isShowTimestamps } from "@shared/boardAccess";
import { getPrintBody, PRINT_BODY_CHOICES, selectPrintGroups, type PrintBodyMode, type PrintLine } from "../lib/boardPrint";
import { useCollapsedSections } from "../lib/collapsedSections";
import { groupPostsBySections } from "../lib/postDnd";
import { useModalChrome } from "../lib/useModalChrome";
import { BoardPrintHeader, BoardPrintPages, preparePrintPages, type PrintPage } from "./BoardPrintPages";

type Props = {
  board: Board;
  sections: Section[];
  posts: Post[];
  open: boolean;
  onClose: () => void;
};

type Options = {
  mode: PrintBodyMode;
  columns: 1 | 2;
  includeFolded: boolean;
  includeFiles: boolean;
  includeAttribution: boolean;
};

export function BoardPrint({ board, sections, posts, open, onClose }: Props) {
  const { collapsed } = useCollapsedSections();
  const [options, setOptions] = useState<Options>({
    mode: "summary",
    columns: 2,
    includeFolded: false,
    includeFiles: false,
    includeAttribution: false,
  });
  const [job, setJob] = useState<{ pages: PrintPage[]; columns: 1 | 2 } | null>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const canGroup = board.format !== "table" && sectionsEnabledForFormat(board.format, board.settings.sectionsEnabled);
  const showAuthor = board.settings.attribution !== false;
  const showDate = isShowTimestamps(board.settings);

  useEffect(() => {
    const clear = () => setJob(null);
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);

  const allGroups = !open ? [] : canGroup && sections.length
    ? groupPostsBySections(sections, posts)
    : [{ id: "all", title: "", posts }];
  const groups = selectPrintGroups(allGroups, collapsed, options.includeFolded);
  const hasFolded = allGroups.some((group) => group.posts.length > 0 && collapsed.has(group.id));

  function printEntry(post: Post, selected: Options) {
    const files = selected.includeFiles
      ? post.attachments.filter((file) => file.type !== POLL_ATTACHMENT_TYPE).map((file) => file.name).join(", ")
      : "";
    return {
      title: post.title.trim() || "제목 없음",
      body: getPrintBody(post.body, selected.mode),
      attribution: selected.includeAttribution
        ? [
            showAuthor && post.authorName,
            showDate && new Date(post.createdAt).toLocaleDateString("ko-KR"),
          ].filter(Boolean).join(" · ")
        : "",
      files: files ? `첨부: ${files}` : "",
    };
  }

  function print() {
    const probe = probeRef.current;
    if (!probe) return;
    const content = groups.map((group) => ({
      title: group.title,
      entries: group.posts.map((post) => {
        const entry = printEntry(post, options);
        const lines: PrintLine[] = [{ kind: "title", text: entry.title }];
        if (entry.attribution) lines.push({ kind: "meta", text: entry.attribution });
        if (entry.body) {
          for (const text of entry.body.split(/\r\n?|\n/)) lines.push({ kind: "body", text });
        }
        if (entry.files) lines.push({ kind: "meta", text: entry.files });
        return lines.map((line) => ({ ...line, postId: post.id }));
      }),
    }));
    const pages = preparePrintPages(probe, content, options.columns);
    // Native print must see the finished sheet during this click, including on Safari.
    flushSync(() => {
      setJob({ pages, columns: options.columns });
      onClose();
    });
    window.print();
  }

  return (
    <>
      {open ? (
        <>
          <div ref={probeRef} className="board-print-paginated board-print-measure" data-columns={options.columns} aria-hidden="true">
            <BoardPrintHeader title={board.title} slug={board.slug} />
          </div>
          <PrintOptionsModal
            options={options}
            onChange={setOptions}
            onClose={onClose}
            onPrint={print}
            count={groups.reduce((total, group) => total + group.posts.length, 0)}
            hasFolded={hasFolded}
            hasAttribution={showAuthor || showDate}
          />
        </>
      ) : null}
      {job ? <BoardPrintPages title={board.title} slug={board.slug} pages={job.pages} columns={job.columns} /> : null}
    </>
  );
}

function PrintOptionsModal({ options, onChange, onClose, onPrint, count, hasFolded, hasAttribution }: {
  options: Options;
  onChange: (options: Options) => void;
  onClose: () => void;
  onPrint: () => void;
  count: number;
  hasFolded: boolean;
  hasAttribution: boolean;
}) {
  const titleId = useId();
  const initialFocusRef = useRef<HTMLInputElement>(null);
  const { containerRef } = useModalChrome({ onClose, initialFocusRef });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        ref={containerRef as RefObject<HTMLFormElement>}
        className="panel modal board-print-options"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (count) onPrint();
        }}
      >
        <h2 id={titleId}>인쇄 옵션</h2>
        <fieldset>
          <legend>인쇄할 내용</legend>
          {PRINT_BODY_CHOICES.map(({ mode, label, description }) => (
            <label className="board-print-choice" key={mode}>
              <input
                ref={options.mode === mode ? initialFocusRef : undefined}
                type="radio"
                name="board-print-mode"
                value={mode}
                checked={options.mode === mode}
                onChange={() => onChange({ ...options, mode })}
              />
              <span><strong>{label}</strong><small>{description}</small></span>
            </label>
          ))}
        </fieldset>
        <label className="field">
          <strong>용지 배치</strong>
          <select value={options.columns} onChange={(event) => onChange({ ...options, columns: event.target.value === "1" ? 1 : 2 })}>
            <option value={2}>2단 — 용지 양쪽 사용</option>
            <option value={1}>1단 — 긴 줄에 용지 전체 너비 사용</option>
          </select>
        </label>
        <fieldset>
          <legend>추가로 포함</legend>
          {hasFolded ? (
            <label className="board-print-choice">
              <input type="checkbox" checked={options.includeFolded} onChange={(e) => onChange({ ...options, includeFolded: e.target.checked })} />
              <span>접힌 섹션의 글</span>
            </label>
          ) : null}
          <label className="board-print-choice">
            <input type="checkbox" checked={options.includeFiles} onChange={(e) => onChange({ ...options, includeFiles: e.target.checked })} />
            <span>첨부 파일명 (파일 내용은 제외)</span>
          </label>
          {hasAttribution ? (
            <label className="board-print-choice">
              <input type="checkbox" checked={options.includeAttribution} onChange={(e) => onChange({ ...options, includeAttribution: e.target.checked })} />
              <span>보드에 표시되는 작성자·작성일</span>
            </label>
          ) : null}
        </fieldset>
        <p className="hint" role="status">
          {count
            ? `현재 검색·필터 결과에서 글 ${count}개를 읽기용 목록으로 인쇄합니다.`
            : hasFolded
              ? "인쇄할 글이 없습니다. 접힌 섹션을 포함해 보세요."
              : "현재 검색·필터 결과에 인쇄할 글이 없습니다."}
        </p>
        <div className="modal-actions">
          <button className="btn secondary" type="button" onClick={onClose}>취소</button>
          <button className="btn" type="submit" disabled={!count}>인쇄 미리보기</button>
        </div>
      </form>
    </div>
  );
}
