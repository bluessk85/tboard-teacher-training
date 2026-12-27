import { lazy, Suspense, useEffect, useRef, useState } from "react";
const NativeBoardWhiteboard = lazy(() => import("./NativeBoardWhiteboard"));
import { Link } from "react-router-dom";
import { POST_COLORS, type Board, type BoardSnapshot } from "@shared/types";
import { resolveGuestCanWrite } from "@shared/boardAccess";
import { spotlightDrawIds } from "@shared/utils";
import { BoardTimer } from "./BoardTimer";
import { api } from "../lib/api";
import type { SubmissionSummary } from "../lib/submissionRoster";
import { Icon } from "./Icon";
type SortBy = "newest" | "oldest" | "score" | "manual";

type Props = {
  snapshot: BoardSnapshot;
  connected: boolean;
  search: string;
  onSearch: (v: string) => void;
  displayName: string;
  onDisplayName: (v: string) => void;
  presentMode: boolean;
  onTogglePresent: () => void;
  onOpenSettings: () => void;
  onOpenShare: () => void;
  sortBy: SortBy;
  onSortBy: (v: SortBy) => void;
  authorFilter: string;
  authorNames: string[];
  onAuthorFilter: (v: string) => void;
  colorFilter: string;
  onColorFilter: (v: string) => void;
  statusFilter: "" | "published" | "pending";
  onStatusFilter: (v: "" | "published" | "pending") => void;
  onTimerStart?: (minutes: number, autoFreeze: boolean) => void;
  onTimerStop?: () => void;
  onRandomSpotlight?: () => void;
  onBoardUpdated?: (board: Board) => void;
  onOpenSubmission?: () => void;
  onOpenAiClassroom?: () => void;
  /** Owner one-click lesson freeze toggle. */
  onToggleFreeze?: (frozen: boolean) => Promise<boolean | void>;
  /** Live roster-based submission count; null/zero total hides the badge. */
  submissionSummary?: SubmissionSummary | null;
};

/** Sticky board chrome: nav, search, share/settings, print/export, present. */
export function BoardBar({
  snapshot,
  connected,
  search,
  onSearch,
  displayName,
  onDisplayName,
  presentMode,
  onTogglePresent,
  onOpenSettings,
  onOpenShare,
  sortBy,
  onSortBy,
  authorFilter,
  authorNames,
  onAuthorFilter,
  colorFilter,
  onColorFilter,
  statusFilter,
  onStatusFilter,
  onTimerStart,
  onTimerStop,
  onRandomSpotlight,
  onBoardUpdated,
  onOpenSubmission,
  onOpenAiClassroom,
  onToggleFreeze,
  submissionSummary,
}: Props) {
  const { board, isOwner } = snapshot;
  const canDraw = isOwner && spotlightDrawIds(snapshot.posts).length > 0;
  const shareLabel =
    snapshot.shareMode === "view"
      ? " · 보기"
      : snapshot.shareMode === "edit"
        ? " · 편집"
        : "";

  const [panel, setPanel] = useState<"search" | "tools" | null>(null);
  const [freezeBusy, setFreezeBusy] = useState(false);
  const [whiteboardOpen, setWhiteboardOpen] = useState(board.settings.nativeWhiteboard === true);
  useEffect(()=>setWhiteboardOpen(board.settings.nativeWhiteboard===true),[board.id]);
  const whiteboardAllowed = isOwner || (snapshot.shareMode !== "submit" && !snapshot.breakoutSectionId);
  const frozen = board.settings.frozen === true || snapshot.frozen === true;
  const nativeCanWrite = isOwner || (snapshot.canWrite && !frozen && resolveGuestCanWrite({
    isOwner:false, visibility:board.visibility, guestRole:board.guestRole, settings:board.settings, shareMode:snapshot.shareMode,
  }));

  async function toggleFreeze() {
    if (!onToggleFreeze || freezeBusy) return;
    setFreezeBusy(true);
    try {
      await onToggleFreeze(!frozen);
    } finally {
      setFreezeBusy(false);
    }
  }
  const rootRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const toolsButtonRef = useRef<HTMLButtonElement>(null);
  const filtered = Boolean(search.trim() || authorFilter || colorFilter || statusFilter);

  useEffect(() => {
    if (!panel || presentMode) return;
    if (panel === "search") searchRef.current?.focus();
    else panelRef.current?.focus();

    function outside(e: PointerEvent) {
      if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setPanel(null);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setPanel(null);
      (panel === "search" ? searchButtonRef : toolsButtonRef).current?.focus();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [panel, presentMode]);

  return (
    <>
    <header className="board-bar" ref={rootRef}>
      <div className="left">
        {isOwner ? (
          <Link to="/dashboard" className="back board-bar-clutter" aria-label="내 보드로">
            <Icon name="back" size={20} />
          </Link>
        ) : null}
        <div className="board-heading">
          <h1>{board.title}</h1>
          {board.description ? <p className="board-bar-clutter">{board.description}</p> : null}
        </div>
        <BoardTimer endsAt={board.settings.timerEndsAt} readoutOnly />
        {board.format === "sandbox" && whiteboardAllowed && !presentMode && <button type="button" className="btn secondary board-tool" onClick={() => setWhiteboardOpen(true)}>화이트보드</button>}
        {isOwner && onToggleFreeze ? (
          <button
            type="button"
            className={`btn secondary board-tool board-freeze-toggle${frozen ? " is-active" : ""}`}
            aria-busy={freezeBusy || undefined}
            disabled={freezeBusy}
            title={frozen ? "게스트 쓰기를 다시 허용합니다" : "게스트 쓰기를 즉시 막습니다"}
            onClick={() => void toggleFreeze()}
          >
            {frozen ? "참여 다시 열기" : "참여 잠그기"}
          </button>
        ) : null}
        {isOwner && onOpenAiClassroom ? (
          <button
            type="button"
            className="btn secondary board-tool"
            title="보드에 물어보기, 교실 레이더, 개별 피드백"
            onClick={() => {
              setPanel(null);
              onOpenAiClassroom();
            }}
          >
            AI 교실
          </button>
        ) : null}
        {isOwner && onOpenSubmission && submissionSummary && submissionSummary.total > 0 ? (
          <button
            type="button"
            className="board-submission-badge"
            title="제출 현황 열기"
            aria-label={`제출 현황 열기: ${submissionSummary.submitted}/${submissionSummary.total}명`}
            onClick={() => {
              setPanel(null);
              onOpenSubmission();
            }}
          >
            제출 {submissionSummary.submitted}/{submissionSummary.total}명
          </button>
        ) : null}
      </div>
      <div className="right">
        <button
          ref={searchButtonRef}
          id="board-search-toggle"
          type="button"
          className={`btn secondary board-tool board-bar-clutter${filtered ? " is-active" : ""}`}
          aria-label="검색 및 필터"
          aria-expanded={panel === "search"}
          aria-controls={panel === "search" ? "board-search-panel" : undefined}
          onClick={() => setPanel(panel === "search" ? null : "search")}
        >
          <Icon name="search" size={18} /><span>검색</span>
        </button>
        {panel === "search" && !presentMode ? (
          <div className="board-tool-panel board-bar-clutter" id="board-search-panel" role="region" aria-label="검색 및 필터">
            <input
              className="search board-bar-clutter board-bar-search-input"
              ref={searchRef}
              type="search"
              enterKeyHint="search"
              aria-label="포스트 검색"
              placeholder="검색"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
            />
            <div className="board-filters">
              <select
                className="search board-bar-clutter board-bar-sort"
                aria-label="정렬"
                value={sortBy}
                onChange={(e) => onSortBy(e.target.value as SortBy)}
              >
                <option value="newest">최신</option>
                <option value="oldest">오래된</option>
                <option value="score">반응</option>
                <option value="manual">수동</option>
              </select>
              <select
                className="search board-bar-clutter board-bar-author"
                aria-label="작성자 필터"
                value={authorFilter}
                onChange={(e) => onAuthorFilter(e.target.value)}
              >
                <option value="">모두</option>
                <option value="__mine__">내 글</option>
                {authorNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                className="search board-bar-clutter board-bar-author"
                aria-label="색 필터"
                value={colorFilter}
                onChange={(e) => onColorFilter(e.target.value)}
              >
                <option value="">모든 색</option>
                {POST_COLORS.map((color, i) => (
                  <option key={color} value={color}>
                    {["흰색", "살구", "민트", "연두", "라일락", "주황", "하늘", "분홍"][i] ?? color}
                  </option>
                ))}
              </select>
              {isOwner ? (
                <select
                  className="search board-bar-clutter board-bar-author"
                  aria-label="상태 필터"
                  value={statusFilter}
                  onChange={(e) => onStatusFilter(e.target.value as "" | "published" | "pending")}
                >
                  <option value="">모든 상태</option>
                  <option value="published">게시됨</option>
                  <option value="pending">대기</option>
                </select>
              ) : null}
            </div>
            {search || authorFilter || colorFilter || statusFilter ? (
              <button type="button" className="btn secondary" onClick={() => {
                onSearch("");
                onAuthorFilter("");
                onColorFilter("");
                onStatusFilter("");
                searchRef.current?.focus();
              }}>검색·필터 초기화</button>
            ) : null}
          </div>
        ) : null}
        <button
          className={`btn secondary board-tool board-bar-present-toggle${presentMode ? " is-active" : ""}`}
          type="button"
          aria-label={presentMode ? "발표 종료" : "발표"}
          aria-pressed={presentMode}
          title={presentMode ? "발표 종료 (Esc)" : "발표 모드"}
          onClick={() => { setPanel(null); onTogglePresent(); }}
        >
          <Icon name={presentMode ? "close" : "play"} size={18} /><span>{presentMode ? "발표 종료" : "발표"}</span>
        </button>
        <button className="btn secondary board-tool board-bar-clutter" type="button" aria-label="공유" onClick={() => {
          setPanel(null);
          onOpenShare();
        }}>
          <Icon name="share" size={18} /><span>공유</span>
        </button>
        <button
          ref={toolsButtonRef}
          className="btn secondary board-tool board-bar-clutter"
          type="button"
          aria-label="보드 도구"
          aria-expanded={panel === "tools"}
          aria-controls={panel === "tools" ? "board-tools-panel" : undefined}
          onClick={() => setPanel(panel === "tools" ? null : "tools")}
        >
          <Icon name="more" size={19} /><span>더보기</span>
        </button>
        {panel === "tools" && !presentMode ? (
          <div ref={panelRef} tabIndex={-1} className="board-tool-panel board-bar-clutter" id="board-tools-panel" role="region" aria-label="보드 도구">
            <span className={`live ${connected ? "on" : ""}`}>{connected ? "실시간" : "재연결…"}{shareLabel}</span>
            <input
              className={`search name board-bar-clutter board-bar-name${board.settings.requireDisplayName ? " name-required" : ""}`}
              aria-label={board.settings.requireDisplayName ? "표시 이름 (필수)" : "표시 이름"}
              placeholder={board.settings.requireDisplayName ? "이름 (필수)" : "표시 이름"}
              value={displayName}
              required={board.settings.requireDisplayName === true}
              onChange={(e) => onDisplayName(e.target.value)}
            />
            <div className="board-tool-actions">
              {whiteboardAllowed && <button className="btn secondary" type="button" onClick={() => {setPanel(null);setWhiteboardOpen(true);}}>화이트보드</button>}
              {isOwner ? (
                <button className="btn secondary" type="button" onClick={() => {
                  toolsButtonRef.current?.focus();
                  setPanel(null);
                  onOpenSettings();
                }}>설정</button>
              ) : null}
              {isOwner ? (
                <a className="btn secondary" href={`/office?board=${encodeURIComponent(board.slug)}`}>오피스 작업실</a>
              ) : null}
              {isOwner && onOpenSubmission ? (
                <button className="btn secondary" type="button" onClick={() => {
                  toolsButtonRef.current?.focus();
                  setPanel(null);
                  onOpenSubmission();
                }}>제출 현황</button>
              ) : null}
              {canDraw && onRandomSpotlight ? (
                <button className="btn secondary" type="button" onClick={() => {
                  setPanel(null);
                  toolsButtonRef.current?.focus();
                  onRandomSpotlight();
                }}>뽑기</button>
              ) : null}
              {isOwner && onBoardUpdated ? (
                <button className="btn secondary" type="button" aria-pressed={board.bookmarked} onClick={() => {
                  void api.setBookmark(board.id, !board.bookmarked).then(({ board: next }) => onBoardUpdated(next));
                }}>{board.bookmarked ? "즐겨찾기 해제" : "즐겨찾기"}</button>
              ) : null}
              {typeof document.documentElement.requestFullscreen === "function" ? (
                <button className="btn secondary" type="button" onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void document.documentElement.requestFullscreen();
                }}>전체화면</button>
              ) : null}
            </div>
            {isOwner ? (
              <BoardTimer
                endsAt={board.settings.timerEndsAt}
                autoFreeze={board.settings.timerAutoFreeze === true}
                isOwner
                onStart={onTimerStart}
                onStop={onTimerStop}
              />
            ) : null}
            <small>만든이: T.Son</small>
          </div>
        ) : null}
      </div>
    </header>
    {whiteboardAllowed && whiteboardOpen && <Suspense fallback={null}><NativeBoardWhiteboard key={board.slug} slug={board.slug} title={board.title} isOwner={isOwner} canWrite={nativeCanWrite} onShare={isOwner ? () => { setWhiteboardOpen(false); onOpenShare(); } : undefined} onClose={() => setWhiteboardOpen(false)}/></Suspense>}
    </>
  );
}
