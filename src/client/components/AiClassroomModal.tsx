import { useEffect, useRef, useState, type RefObject } from "react";
import type { Section } from "@shared/types";
import type {
  AiBoardAnswerResponse,
  AiClassroomRadar,
  AiFeedbackDraft,
  AiFeedbackTone,
} from "@shared/aiTypes";
import { postPermalink } from "@shared/utils";
import { api } from "../lib/api";
import { runFeedbackBatches, applyFeedbackBatches } from "../lib/feedbackBatches";
import { writeClipboard } from "../lib/clipboard";
import { useModalChrome } from "../lib/useModalChrome";
import "../styles/ai-classroom.css";

const AI_TABS = [
  ["ask", "보드에 물어보기"],
  ["radar", "교실 레이더"],
  ["feedback", "개별 피드백"],
] as const;
type Tab = typeof AI_TABS[number][0];

const BOARD_ASK_EXAMPLES = [
  ["의견 정리", "겹치는 의견과 서로 다른 의견을 나눠 정리해 줘"],
  ["토론 질문 만들기", "이 글들을 참고해서 다음 수업에서 던질 질문 3개를 뽑아 줘"],
  ["결과보고 초안", "이 보드의 활동을 3문장 결과보고 초안으로 써 줘"],
] as const;

type FeedbackScope = { sectionId: string | null; tone: AiFeedbackTone; onlyUncommented: boolean; customPrompt?: string };
type FeedbackResume = { scope: FeedbackScope; ids: string[]; total: number; unavailable: number };
type FeedbackProgress = { total: number; generated: number; remaining: number; unavailable: number; phase: "running" | "done" | "paused" };

type DraftRow = AiFeedbackDraft & {
  selected: boolean;
  itemPrompt: string;
  applied?: boolean;
};

function friendlyAiError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : "";
  if (!msg) return fallback;
  if (/load failed|failed to fetch|networkerror|aborted/i.test(msg)) {
    return "AI 응답 연결이 지연되어 중단되었습니다. 잠시 후 다시 누르거나 특정 섹션을 선택해 시도해 주세요.";
  }
  return msg;
}

const FEEDBACK_PROMPT_CHIPS = [
  "다정한 반말로 써 줘",
  "50자 이내로 짧고 따뜻하게",
  "호칭 없이 글 내용만 구체적으로 공감해 줘",
] as const;

export function AiClassroomModal({
  boardId,
  boardTitle,
  boardSlug,
  sections,
  postCount,
  onSpotlightPost,
  onAppliedComments,
  onClose,
}: {
  boardId: string;
  boardTitle: string;
  boardSlug: string;
  sections: Section[];
  postCount: number;
  onSpotlightPost?: (postId: string) => void;
  onAppliedComments?: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("ask");
  const [askPrompt, setAskPrompt] = useState("");
  const [askResult, setAskResult] = useState<AiBoardAnswerResponse | null>(null);
  const [askBusy, setAskBusy] = useState(false);
  const [sectionId, setSectionId] = useState<string>("");
  const [radarPrompt, setRadarPrompt] = useState("");
  const [radar, setRadar] = useState<AiClassroomRadar | null>(null);
  const [radarMeta, setRadarMeta] = useState<{
    analyzedCount: number;
    totalCount?: number;
    model: string;
  } | null>(null);
  const [radarBusy, setRadarBusy] = useState(false);

  const [tone, setTone] = useState<AiFeedbackTone>("warm");
  const [onlyUncommented, setOnlyUncommented] = useState(true);
  const [feedbackPrompt, setFeedbackPrompt] = useState("");
  const [authorName, setAuthorName] = useState("선생님");
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [draftScope, setDraftScope] = useState("");
  const [draftBusy, setDraftBusy] = useState(false);
  const [feedbackProgress, setFeedbackProgress] = useState<FeedbackProgress | null>(null);
  const [feedbackResume, setFeedbackResume] = useState<FeedbackResume | null>(null);
  const draftRun = useRef<AbortController | null>(null);
  useEffect(() => () => draftRun.current?.abort(), []);
  const [applyBusy, setApplyBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const askInputRef = useRef<HTMLTextAreaElement>(null);
  const { containerRef } = useModalChrome({
    onClose,
    initialFocusRef: closeBtnRef,
  });

  const busy = askBusy || radarBusy || draftBusy || applyBusy || rowBusyId !== null;
  const sourceUrl = (postId: string) => postPermalink("", boardSlug, postId);

  function changeSection(nextSectionId: string) {
    setSectionId(nextSectionId);
    setAskResult(null);
    setRadar(null);
    setRadarMeta(null);
    setFeedbackProgress(null);
    setError(null);
    setNotice(null);
  }

  const sectionSelect = (id: string) => (
    <select id={id} aria-label="읽을 범위" value={sectionId} disabled={busy}
      onChange={(event) => changeSection(event.target.value)}>
      <option value="">전체 보드</option>
      {sections.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
    </select>
  );

  function changeAskPrompt(prompt: string) {
    setAskPrompt(prompt);
    setAskResult(null);
    setError(null);
    setNotice(null);
  }

  async function copyAnswer() {
    const answer = askResult?.result.answer;
    if (!answer) return;
    try {
      await writeClipboard(answer);
      setNotice("답변을 복사했어요.");
    } catch {
      setNotice("복사하지 못했어요. 답변 내용을 선택해 직접 복사해 주세요.");
    }
  }

  function sourceLinks(postIds: string[]) {
    return (
      <div className="ai-source-links">
        {postIds.slice(0, 3).map((id, index) => (
          <a key={id} href={sourceUrl(id)} target="_blank" rel="noopener noreferrer">
            근거 글 {index + 1} (새 탭)
          </a>
        ))}
      </div>
    );
  }

  async function runAsk() {
    if (busy || !askPrompt.trim()) return;
    setError(null);
    setNotice(null);
    setAskResult(null);
    setAskBusy(true);
    try {
      setAskResult(await api.aiAskBoard(boardId, { prompt: askPrompt.trim(), sectionId: sectionId || undefined }));
    } catch (err) {
      setError(friendlyAiError(err, "보드에 답을 요청하지 못했습니다."));
    } finally {
      setAskBusy(false);
    }
  }

  async function runRadar() {
    setError(null);
    setNotice(null);
    setRadar(null);
    setRadarMeta(null);
    setRadarBusy(true);
    try {
      const res = await api.aiClassroomRadar(boardId, {
        sectionId: sectionId || null,
        customPrompt: radarPrompt.trim() || undefined,
      });
      setRadar(res.radar);
      setRadarMeta({
        analyzedCount: res.analyzedCount,
        totalCount: res.totalCount,
        model: res.model,
      });
    } catch (err) {
      setError(friendlyAiError(err, "교실 레이더 분석에 실패했습니다."));
    } finally {
      setRadarBusy(false);
    }
  }

  const feedbackScope: FeedbackScope = { sectionId: sectionId || null, tone, onlyUncommented,
    customPrompt: feedbackPrompt.trim() || undefined };
  const canResume = !!feedbackResume && feedbackResume.ids.length > 0 &&
    JSON.stringify(feedbackResume.scope) === JSON.stringify(feedbackScope);

  async function runFeedbackDrafts(resume = false) {
    if (busy || draftRun.current || (resume && !canResume)) return;
    setError(null);
    setNotice(null);
    setDraftBusy(true);
    setFeedbackProgress(resume
      ? { total: feedbackResume!.total, generated: drafts.length, remaining: feedbackResume!.ids.length, unavailable: feedbackResume!.unavailable, phase: "running" }
      : { total: 0, generated: 0, remaining: 0, unavailable: 0, phase: "running" });
    const controller = new AbortController();
    draftRun.current = controller;
    const scope = feedbackScope;
    let outstanding = resume ? feedbackResume!.ids : [];
    let total = resume ? feedbackResume!.total : 0;
    let unavailable = resume ? feedbackResume!.unavailable : 0;
    let generated = resume ? drafts.length : 0;
    let first = true;
    try {
      const result = await runFeedbackBatches({
        request: (postIds) => api.aiFeedbackDrafts(boardId, { ...scope, postIds }, controller.signal),
        signal: controller.signal,
        initialIds: resume ? feedbackResume!.ids : undefined,
        initialTotal: total,
        initialUnavailable: unavailable,
        onBatch: (progress) => {
          total = progress.total;
          outstanding = progress.outstanding;
          unavailable = progress.unavailable;
          const rows = progress.drafts.map((d) => ({ ...d, selected: false, itemPrompt: "", applied: false }));
          const replace = first && !resume;
          setDrafts((prev) => replace ? rows : [...prev, ...rows.filter((d) => !prev.some((p) => p.postId === d.postId))]);
          generated += rows.length;
          first = false;
          setDraftScope(sections.find((section) => section.id === scope.sectionId)?.title ?? "전체 보드");
          setFeedbackResume(outstanding.length ? { scope, ids: outstanding, total, unavailable } : null);
          setFeedbackProgress({ total, generated, remaining: outstanding.length, unavailable, phase: "running" });
          setNotice(`대상 ${total}개 중 초안 ${generated}개 생성 · 남은 글 ${outstanding.length}개${unavailable ? ` · 상태 변경 ${unavailable}개` : ""}`);
        },
      });
      if (controller.signal.aborted) return;
      outstanding = result.outstanding;
      unavailable = result.unavailable;
      setFeedbackResume(outstanding.length ? { scope, ids: outstanding, total, unavailable } : null);
      setFeedbackProgress({ total, generated, remaining: outstanding.length, unavailable, phase: outstanding.length || unavailable ? "paused" : "done" });
      setNotice(`대상 ${total}개 중 초안 ${generated}개 생성${outstanding.length || unavailable ? "." : " 완료."}${outstanding.length ? ` 누락 ${outstanding.length}개는 이어서 생성할 수 있어요.` : ""}${unavailable ? ` 상태가 바뀐 글 ${unavailable}개는 제외했어요.` : ""} 확인한 댓글만 선택해 주세요.`);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (outstanding.length) setFeedbackResume({ scope, ids: outstanding, total, unavailable });
      setFeedbackProgress({ total, generated, remaining: outstanding.length, unavailable, phase: "paused" });
      setError(friendlyAiError(err, "개별 피드백 초안 생성에 실패했습니다."));
      if (generated) setNotice(`이미 만든 초안 ${generated}개는 보존했어요. 남은 글 ${outstanding.length}개는 이어서 생성할 수 있어요.`);
    } finally {
      if (draftRun.current === controller) draftRun.current = null;
      if (!controller.signal.aborted) setDraftBusy(false);
    }
  }

  async function regenerateSingleDraft(row: DraftRow) {
    setError(null);
    setNotice(null);
    setRowBusyId(row.postId);
    try {
      const mergedPrompt = [feedbackPrompt.trim(), row.itemPrompt.trim()]
        .filter(Boolean)
        .join(" / ");
      const res = await api.aiFeedbackDrafts(boardId, {
        tone,
        onlyUncommented: false,
        customPrompt: mergedPrompt || undefined,
        postIds: [row.postId],
      });
      const updated = res.drafts[0];
      if (!updated) {
        setError("해당 글의 새 초안을 만들지 못했습니다. 다시 시도해 주세요.");
        return;
      }
      setDrafts((prev) =>
        prev.map((d) =>
          d.postId === row.postId
            ? { ...d, comment: updated.comment, evidence: updated.evidence, applied: false, selected: false }
            : d,
        ),
      );
    } catch (err) {
      setError(friendlyAiError(err, "개별 댓글 다시 쓰기에 실패했습니다."));
    } finally {
      setRowBusyId(null);
    }
  }

  async function applySingleFeedback(row: DraftRow) {
    const trimmed = row.comment.trim();
    if (!trimmed) {
      setError("등록할 댓글 내용을 입력해 주세요.");
      return;
    }
    setError(null);
    setNotice(null);
    setRowBusyId(row.postId);
    try {
      const res = await api.aiFeedbackApply(boardId, {
        authorName: authorName.trim() || "선생님",
        items: [{ postId: row.postId, comment: trimmed }],
      });
      if (!res.comments.some((comment) => comment.postId === row.postId)) {
        setError("글이 삭제되었거나 게시 상태가 바뀌어 댓글을 등록하지 못했습니다.");
        return;
      }
      setDrafts((prev) =>
        prev.map((d) =>
          d.postId === row.postId ? { ...d, applied: true, selected: false } : d,
        ),
      );
      setNotice(`'${row.postTitle || row.authorName}' 글에 댓글을 등록했습니다.`);
      await onAppliedComments?.();
    } catch (err) {
      setError(friendlyAiError(err, "댓글 등록에 실패했습니다."));
    } finally {
      setRowBusyId(null);
    }
  }

  async function applySelectedFeedback() {
    const chosen = drafts
      .filter((d) => d.selected && !d.applied && d.comment.trim())
      .map((d) => ({ postId: d.postId, comment: d.comment.trim() }));
    if (chosen.length === 0) {
      setError("적용할 피드백을 1개 이상 선택해 주세요.");
      return;
    }
    setError(null);
    setNotice(null);
    setApplyBusy(true);
    let appliedCount = 0;
    try {
      const count = await applyFeedbackBatches(chosen,
        items => api.aiFeedbackApply(boardId, { authorName: authorName.trim() || "선생님", items }),
        ids => {
          const appliedIds = new Set(ids);
          appliedCount += ids.length;
          setDrafts(prev => prev.map(d => appliedIds.has(d.postId) ? { ...d, applied: true, selected: false } : d));
          setNotice(`선택한 ${chosen.length}개 중 ${appliedCount}개 댓글 등록 중…`);
        });
      setNotice(count === chosen.length
        ? `${count}개 글에 댓글을 등록했어요.`
        : `선택한 ${chosen.length}개 중 ${count}개에 등록했어요. 남은 글의 게시 상태를 확인해 주세요.`);
    } catch (err) {
      setError(friendlyAiError(err, "일괄 댓글 등록에 실패했습니다.") + " 중단된 묶음은 실제 등록 여부를 확인한 뒤 다시 시도해 주세요.");
      if (appliedCount) setNotice(`확인된 댓글 ${appliedCount}개는 등록됐어요.`);
    } finally {
      try { await onAppliedComments?.(); } finally { setApplyBusy(false); }
    }
  }

  const selectedCount = drafts.filter((d) => d.selected && !d.applied && d.comment.trim()).length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={containerRef as RefObject<HTMLDivElement>}
        className="panel modal ai-classroom-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-classroom-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head-row">
          <div className="ai-modal-heading">
            <h2 id="ai-classroom-title">AI 교실</h2>
            <p className="modal-sub">
              {boardTitle} · 게시글 {postCount}개
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="modal-close-btn"
            aria-label="닫기"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="ai-classroom-tabs" role="group" aria-label="AI 교실 도구">
          {AI_TABS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              className="ai-classroom-tab"
              disabled={busy}
              onClick={() => {
                setTab(value);
                setError(null);
                setNotice(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {tab !== "ask" ? (
          <div className="ai-classroom-controls">
            {sections.length > 0 ? sectionSelect("ai-classroom-scope") : null}

            {tab === "radar" ? (
              <button
                type="button"
                className="btn"
                disabled={busy || postCount === 0}
                onClick={() => void runRadar()}
              >
                {radarBusy ? "학급 흐름 분석 중…" : radar ? "다시 분석" : "지금 학급 흐름 분석"}
              </button>
            ) : tab === "feedback" ? (
              <>
                <select
                  aria-label="피드백 톤"
                  disabled={busy}
                  value={tone}
                  onChange={(e) => setTone(e.target.value as AiFeedbackTone)}
                >
                  <option value="warm">따뜻한 칭찬</option>
                  <option value="coaching">생각 확장 코칭</option>
                  <option value="rubric">기준 점검·보완</option>
                </select>
                <label className="ai-check-pill">
                  <input
                    type="checkbox"
                    checked={onlyUncommented}
                    disabled={busy}
                    onChange={(e) => setOnlyUncommented(e.target.checked)}
                  />
                  <span>댓글 없는 글만</span>
                </label>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || postCount === 0}
                  onClick={() => void runFeedbackDrafts()}
                >
                  {draftBusy ? "초안 작성 중…" : "개별 피드백 초안 만들기"}
                </button>
                {canResume ? <button type="button" className="btn secondary" disabled={busy}
                  onClick={() => void runFeedbackDrafts(true)}>남은 {feedbackResume!.ids.length}개 이어서 생성</button> : null}
              </>
            ) : null}
          </div>
        ) : null}

        {tab === "radar" ? (
          <div className="ai-custom-prompt-bar">
            <input
              type="text"
              aria-label="추가 분석 프롬프트"
              value={radarPrompt}
              onChange={(e) => setRadarPrompt(e.target.value)}
              placeholder="분석 관점 프롬프트 (선택, 예: 고마운 마음 표현 중심으로 묶어 줘)"
              disabled={radarBusy}
            />
          </div>
        ) : tab === "feedback" ? (
          <div className="ai-custom-prompt-bar">
            <input
              type="text"
              aria-label="댓글 작성 프롬프트"
              value={feedbackPrompt}
              onChange={(e) => setFeedbackPrompt(e.target.value)}
              placeholder="댓글 프롬프트 (선택, 예: 다정한 반말로, 50자 이내, 이모지 1개)"
              disabled={draftBusy}
            />
            <div className="ai-example-chips">
              {FEEDBACK_PROMPT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="ai-example-chip"
                  disabled={draftBusy}
                  onClick={() => setFeedbackPrompt(chip)}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {tab !== "ask" && error ? <p className="ai-inline-error" role="alert">{error}</p> : null}
        {tab === "feedback" && feedbackProgress ? (
          <div className="ai-inline-ok ai-feedback-progress" role="status">
            <div className="ai-feedback-progress-head">
              <strong>{feedbackProgress.phase === "running"
                ? feedbackProgress.total ? "다음 글의 초안 작성 중…" : "대상 게시물 확인 중…"
                : feedbackProgress.phase === "done" ? "초안 생성 완료" : "초안 결과 확인 필요"}</strong>
              <span>{feedbackProgress.total ? `${feedbackProgress.generated} / ${feedbackProgress.total}개` : "대상 확인 중"}</span>
            </div>
            <div className={`ai-feedback-progress-track${!feedbackProgress.total && feedbackProgress.phase === "running" ? " is-indeterminate" : ""}`}
              role="progressbar" aria-label="피드백 생성 진행률" aria-valuemin={0}
              aria-valuemax={feedbackProgress.total || 100}
              aria-valuenow={feedbackProgress.total ? feedbackProgress.generated : undefined}
              aria-valuetext={feedbackProgress.total ? `${feedbackProgress.generated}개 생성, ${feedbackProgress.remaining}개 남음` : "대상 확인 중"}>
              <span style={{ width: feedbackProgress.total ? `${Math.min(100, feedbackProgress.generated / feedbackProgress.total * 100)}%` : "30%" }} />
            </div>
            <div className="ai-feedback-progress-detail">{notice || "대상 글을 5개씩 처리하며 초안이 나오는 즉시 아래에 추가됩니다."}</div>
          </div>
        ) : notice ? <p className="ai-inline-ok" role="status">{notice}</p> : null}

        <div className="ai-classroom-body">
          {tab === "ask" ? (
            <>
              <form className="ai-prompt-row ai-ask-form" onSubmit={(event) => { event.preventDefault(); void runAsk(); }}>
                <div className="ai-ask-scope">
                  {sections.length ? <><label htmlFor="ai-ask-scope">읽을 범위</label>{sectionSelect("ai-ask-scope")}</>
                    : <span>읽을 범위: <strong>전체 보드</strong></span>}
                </div>
                <label className="ai-ask-label" htmlFor="ai-board-ask">보드 글로 무엇을 할까요?</label>
                <textarea
                  ref={askInputRef}
                  id="ai-board-ask"
                  value={askPrompt}
                  maxLength={800}
                  rows={3}
                  disabled={askBusy}
                  onChange={(event) => changeAskPrompt(event.target.value)}
                  aria-describedby="ai-board-ask-help"
                  placeholder="예: 자주 나온 의견을 세 가지로 묶어 줘."
                />
                <div className="ai-ask-actions">
                  <button className="btn" type="submit" disabled={askBusy || !askPrompt.trim() || postCount === 0}>
                    {askBusy ? "답변 만드는 중…" : error ? "다시 요청" : "답변 만들기"}
                  </button>
                  {!askPrompt.trim() && postCount > 0 ? <small>질문을 쓰거나 아래 예시를 골라 보세요.</small> : null}
                </div>
                {error ? <p className="ai-inline-error" role="alert">{error}</p> : null}
                <div className="ai-example-chips" role="group" aria-label="질문 예시">
                  {BOARD_ASK_EXAMPLES.map(([label, prompt]) => (
                    <button key={label} type="button" className="ai-example-chip" disabled={askBusy}
                      onClick={() => { changeAskPrompt(prompt); askInputRef.current?.focus(); }}>
                      {label}
                    </button>
                  ))}
                </div>
                <p id="ai-board-ask-help" className="ai-ask-help">
                  게시글·댓글·텍스트 첨부를 Cloudflare AI가 읽어요. 결과는 자동 게시하지 않아요.
                </p>
                <details className="ai-ask-details">
                  <summary>읽는 자료 자세히</summary>
                  <p>선택한 범위의 게시글과 댓글을 읽어요. 첨부는 UTF-8 텍스트 파일(TXT·MD·CSV·TSV)만 읽어요. 이미지·PDF·외부 링크는 읽지 않아요.</p>
                </details>
              </form>
              <div role="status" className="ai-ask-status">
                {askBusy ? "게시글·댓글과 텍스트 첨부를 읽고 있어요." : askResult ? (
                  <div className="ai-preview-meta">
                    <span className="ai-pill">게시글 {askResult.analyzedCount}/{askResult.totalCount}개 · 댓글 {askResult.commentCount}개 · 텍스트 첨부 {askResult.textAttachmentCount}개</span>
                    {askResult.skippedAttachmentCount > 0 ? <span>읽지 못한 첨부 {askResult.skippedAttachmentCount}개</span> : null}
                  </div>
                ) : postCount === 0 ? "아직 게시된 글이 없어요." : null}
              </div>
              {askResult ? (
                <section className="ai-preview-card" aria-label="보드에 물어보기 결과">
                  <div className="ai-preview-head">
                    <strong>보드에서 찾은 답</strong>
                    {askResult.result.answer ? (
                      <button className="btn secondary ai-mini-btn" type="button" onClick={() => void copyAnswer()}>답변 복사</button>
                    ) : null}
                  </div>
                  <p className="ai-text-result">
                    {askResult.result.answer ?? "읽은 글에서 확인할 근거를 찾지 못했어요. 요청을 더 구체적으로 쓰거나 다른 섹션을 선택해 보세요."}
                  </p>
                  {askResult.result.sources.length ? (
                    <div className="ai-ask-sources">
                      <strong>근거 게시글</strong>
                      <ul>
                        {askResult.result.sources.map(({ postId, title, quote }) => (
                          <li key={postId}>
                            <a href={sourceUrl(postId)} target="_blank" rel="noopener noreferrer">{title} (새 탭)</a>
                            <p>“{quote}”</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </>
          ) : tab === "radar" ? (
            radar ? (
              <>
                <div className="ai-preview-card">
                  <div className="ai-preview-head">
                    <strong>읽은 글에서 보인 흐름</strong>
                    {radarMeta ? (
                      <span className="ai-pill">
                        {radarMeta.totalCount && radarMeta.totalCount > radarMeta.analyzedCount
                          ? `${radarMeta.analyzedCount}개 글 분석 · 텍스트 없는 카드 제외`
                          : `${radarMeta.analyzedCount}개 글 분석`}
                      </span>
                    ) : null}
                  </div>
                  <p style={{ margin: 0, lineHeight: 1.5 }}>{radar.summary}</p>
                  <p style={{ margin: 0, fontSize: "var(--text-sm, 0.84rem)", color: "var(--accent)", fontWeight: 650 }}>
                    추천 발문: {radar.nextAction}
                  </p>
                </div>

                {radar.clusters.length > 0 ? (
                  <div className="ai-radar-section">
                    <h3>생각 묶음 ({radar.clusters.length})</h3>
                    <div className="ai-radar-grid">
                      {radar.clusters.map((c, idx) => (
                        <div key={`${c.label}-${idx}`} className="ai-radar-card">
                          <div className="ai-preview-head">
                            <strong>{c.label}</strong>
                            <span className="ai-pill">{c.postIds.length}개 글</span>
                          </div>
                          <p style={{ margin: 0, color: "var(--muted)" }}>{c.insight}</p>
                          {sourceLinks(c.postIds)}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {radar.misconceptions.length > 0 ? (
                  <div className="ai-radar-section">
                    <h3>확인할 개념과 근거</h3>
                    <div className="ai-radar-grid">
                      {radar.misconceptions.map((m, idx) => (
                        <div key={`${m.topic}-${idx}`} className="ai-radar-card warn">
                          <div className="ai-preview-head">
                            <strong>{m.topic}</strong>
                            <span className="ai-pill warn">확인 필요</span>
                          </div>
                          <p style={{ margin: 0 }}>{m.detail}</p>
                          {sourceLinks(m.postIds)}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {radar.spotlights.length > 0 ? (
                  <div className="ai-radar-section">
                    <h3>발표 추천 카드</h3>
                    {radar.spotlights.map((s) => (
                      <div key={s.postId} className="ai-spotlight-item">
                        <div>
                          <strong>{s.authorName}</strong>
                          <p style={{ margin: "0.2rem 0 0", fontSize: "var(--text-sm, 0.84rem)", color: "var(--muted)" }}>
                            {s.reason}
                          </p>
                        </div>
                        {onSpotlightPost ? (
                          <button
                            type="button"
                            className="btn secondary"
                            onClick={() => {
                              onSpotlightPost(s.postId);
                              onClose();
                            }}
                          >
                            화면에 띄우기
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="ai-preview-card">
                <strong>지금 올라온 글에서 수업의 다음 질문을 찾아요</strong>
                <p style={{ margin: 0, fontSize: "var(--text-sm, 0.84rem)", color: "var(--muted)" }}>
                  전체 보드 또는 선택한 섹션의 글을 읽고, 생각의 흐름·확인할 개념·발표할 글을 골라요. 결과에서 근거 글을 바로 열 수 있어요.
                </p>
                <p className="ai-preview-meta">
                  Cloudflare AI는 게시글의 제목과 본문만 읽어요. 댓글과 첨부는 제외해요.
                </p>
              </div>
            )
          ) : drafts.length > 0 ? (
            <>
              <div className="ai-classroom-controls ai-bulk-bar">
                <span className="ai-pill">초안 범위: {draftScope}</span>
                <label className="ai-author-inline">
                  <span>작성자</span>
                  <input
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || selectedCount === 0}
                  onClick={() => void applySelectedFeedback()}
                >
                  {applyBusy ? "댓글 등록 중…" : `선택한 ${selectedCount}건 일괄 달기`}
                </button>
              </div>
              <div className="ai-feedback-list">
                {drafts.map((row) => {
                  const isRowBusy = rowBusyId === row.postId;
                  return (
                    <div
                      key={row.postId}
                      className={`ai-feedback-item${row.applied ? " is-applied" : ""}`}
                    >
                      <div className="ai-feedback-item-head">
                        <label>
                          <input
                            type="checkbox"
                            checked={row.selected}
                            disabled={row.applied || applyBusy}
                            onChange={(e) =>
                              setDrafts((prev) =>
                                prev.map((d) =>
                                  d.postId === row.postId
                                    ? { ...d, selected: e.target.checked }
                                    : d,
                                ),
                              )
                            }
                          />
                          <span>{row.authorName}</span>
                        </label>
                        <div className="ai-feedback-item-meta">
                          {row.applied ? <span className="ai-pill">등록 완료</span> : null}
                          <span className="ai-feedback-post-title">{row.postTitle}</span>
                        </div>
                      </div>
                      {row.evidence ? <small>근거: “{row.evidence}”</small> : <small>근거 인용을 확인하지 못했어요. 원문과 대조해 주세요.</small>}
                      <textarea
                        aria-label={`${row.authorName} 댓글 내용`}
                        value={row.comment}
                        disabled={isRowBusy}
                        onChange={(e) =>
                          setDrafts((prev) =>
                            prev.map((d) =>
                              d.postId === row.postId
                                ? { ...d, comment: e.target.value, applied: false }
                                : d,
                            ),
                          )
                        }
                      />
                      <div className="ai-feedback-row-actions">
                        <input
                          type="text"
                          className="ai-row-prompt-input"
                          aria-label={`${row.authorName} 개별 수정 프롬프트`}
                          value={row.itemPrompt}
                          disabled={isRowBusy}
                          placeholder="이 댓글만 다시 쓰기 지시 (예: 반말로 짧게)"
                          onChange={(e) =>
                            setDrafts((prev) =>
                              prev.map((d) =>
                                d.postId === row.postId
                                  ? { ...d, itemPrompt: e.target.value }
                                  : d,
                              ),
                            )
                          }
                        />
                        <div className="ai-row-action-btns">
                          <button
                            type="button"
                            className="btn secondary ai-mini-btn"
                            disabled={busy}
                            onClick={() => void regenerateSingleDraft(row)}
                          >
                            {isRowBusy ? "작성 중…" : "AI 다시 쓰기"}
                          </button>
                          <button
                            type="button"
                            className="btn ai-mini-btn"
                            disabled={busy || !row.comment.trim()}
                            onClick={() => void applySingleFeedback(row)}
                          >
                            {row.applied ? "다시 달기" : "이 댓글만 달기"}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="ai-preview-card">
              <strong>학생별 개별 피드백 초안 → 직접 수정·프롬프트 재생성·1클릭 댓글</strong>
              <p style={{ margin: 0, fontSize: "var(--text-sm, 0.84rem)", color: "var(--muted)" }}>
                원하는 톤이나 프롬프트를 입력해 초안을 만든 뒤, 각 학생 댓글을 직접 고치거나 개별 프롬프트로 다시 써서 하나씩 또는 한 번에 달 수 있습니다.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
