import { useEffect, useMemo, useState } from "react";
import type { PollView } from "@shared/types";
import { api } from "../lib/api";

type Props = {
  postId: string;
  poll: PollView;
  onUpdated: (poll: PollView) => void;
  compact?: boolean;
  /** Frozen guest: show the poll, do not accept a vote. */
  readOnly?: boolean;
};

export function PollBlock({ postId, poll, onUpdated, compact, readOnly = false }: Props) {
  const voteOpen = !readOnly && poll.canVote && !poll.closed;
  const [draft, setDraft] = useState<string[]>(() => poll.myOptionIds);
  const [editing, setEditing] = useState(
    () => voteOpen && !poll.hasVoted && !poll.showResults,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!voteOpen) {
      setDraft(poll.myOptionIds);
      setEditing(false);
      return;
    }
    if (editing) return;
    setDraft(poll.myOptionIds);
    if (!poll.hasVoted && !poll.showResults) return;
    setEditing(false);
  }, [poll, editing, voteOpen]);

  const total = poll.totalVoters || 0;
  const isMulti = poll.mode === "multi";
  const modeLabel =
    poll.mode === "quiz" ? "퀴즈" : poll.mode === "multi" ? "복수 선택" : "단일 선택";
  const leadingIds = useMemo(
    () => new Set(poll.leadingOptionIds ?? []),
    [poll.leadingOptionIds],
  );
  const rosterByOption = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const row of poll.votersByOption ?? []) {
      map.set(row.optionId, row.names);
    }
    return map;
  }, [poll.votersByOption]);

  function toggleOption(id: string) {
    if (!editing || !voteOpen) return;
    setDraft((prev) => {
      if (isMulti) {
        return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      }
      return [id];
    });
  }

  async function submit() {
    if (!voteOpen) return;
    if (!draft.length) {
      setError("선택지를 골라 주세요");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { poll: next } = await api.votePoll(postId, draft);
      onUpdated(next);
      setDraft(next.myOptionIds);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "투표 실패");
    } finally {
      setBusy(false);
    }
  }

  async function revealResults() {
    setBusy(true);
    setError("");
    try {
      const { poll: next } = await api.revealPollResults(postId);
      onUpdated(next);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "공개 실패");
    } finally {
      setBusy(false);
    }
  }

  async function closePoll() {
    setBusy(true);
    setError("");
    try {
      const { poll: next } = await api.closePoll(postId);
      onUpdated(next);
      setDraft(next.myOptionIds);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "마감 실패");
    } finally {
      setBusy(false);
    }
  }

  const question = poll.question?.trim() ?? "";

  return (
    <div className={`poll-block ${compact ? "compact" : ""}`}>
      <div className="poll-head">
        <span className="poll-badge">{modeLabel}</span>
        {voteOpen && poll.hasVoted && !editing ? (
          <button type="button" className="linkish" onClick={() => setEditing(true)}>
            다시 고르기
          </button>
        ) : null}
      </div>
      {question ? <h4 className="poll-question">{question}</h4> : null}
      {poll.peeking ? <p className="poll-peek">학생에게는 아직 안 보입니다</p> : null}
      <div className="poll-options">
        {poll.options.map((opt) => {
          const selected = editing
            ? draft.includes(opt.id)
            : poll.myOptionIds.includes(opt.id);
          const count = opt.count ?? 0;
          const pct = poll.showResults && !editing && total > 0 ? Math.round((count / total) * 100) : 0;
          const isCorrect = poll.correctOptionId === opt.id;
          const showResults = poll.showResults && !editing;
          const isLeading = showResults && leadingIds.has(opt.id);
          const roster = showResults ? rosterByOption.get(opt.id) ?? [] : [];

          return (
            <div key={opt.id} className="poll-opt-stack">
              <button
                type="button"
                className={`poll-opt ${selected && !showResults ? "selected" : ""} ${showResults && isCorrect ? "correct" : ""} ${isLeading ? "leading" : ""}`}
                disabled={busy || !editing || !voteOpen}
                onClick={() => (editing && voteOpen ? toggleOption(opt.id) : undefined)}
              >
                {showResults ? (
                  <span className="poll-bar" style={{ width: `${pct}%` }} aria-hidden />
                ) : null}
                <span className="poll-opt-row">
                  <span className="poll-label">
                    {isMulti && editing ? (
                      <span className={`poll-box ${selected ? "on" : ""}`} aria-hidden />
                    ) : !isMulti && editing ? (
                      <span className={`poll-radio ${selected ? "on" : ""}`} aria-hidden />
                    ) : null}
                    {opt.label}
                    {isLeading ? <em> 1등</em> : null}
                    {showResults && isCorrect ? <em> 정답</em> : null}
                  </span>
                  {showResults ? (
                    <span className="poll-meta">
                      {pct}% · {count}
                    </span>
                  ) : null}
                </span>
              </button>
              {roster.length ? (
                <p className="poll-roster">{roster.join(", ")}</p>
              ) : null}
            </div>
          );
        })}
      </div>
      {editing && voteOpen ? (
        <div className="poll-actions">
          <button className="btn" type="button" disabled={busy || !draft.length} onClick={() => void submit()}>
            {busy ? "제출 중…" : poll.hasVoted ? "변경 저장" : "투표하기"}
          </button>
          {poll.hasVoted ? (
            <button
              className="btn secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(poll.myOptionIds);
                setEditing(false);
                setError("");
              }}
            >
              취소
            </button>
          ) : null}
          {poll.canClose ? (
            <button className="btn secondary" type="button" disabled={busy} onClick={() => void closePoll()}>
              마감
            </button>
          ) : null}
        </div>
      ) : (
        <div className="poll-actions">
          {voteOpen && !poll.hasVoted && poll.showResults ? (
            <button className="btn secondary" type="button" disabled={busy} onClick={() => setEditing(true)}>
              투표하기
            </button>
          ) : null}
          {poll.hasVoted && poll.showResults ? (
            <p className="poll-foot">{total}명 참여</p>
          ) : null}
          {poll.canRevealResults ? (
            <button className="btn secondary" type="button" disabled={busy} onClick={() => void revealResults()}>
              공개하기
            </button>
          ) : null}
          {poll.canClose ? (
            <button className="btn secondary" type="button" disabled={busy} onClick={() => void closePoll()}>
              마감
            </button>
          ) : null}
        </div>
      )}
      {!editing &&
      !poll.peeking &&
      poll.resultVisibility === "author_reveal" &&
      !poll.resultsVisible &&
      !poll.canRevealResults &&
      !poll.closed ? (
        <p className="poll-foot">
          결과는 작성자(또는 보드 소유자)가 공개한 뒤 볼 수 있습니다
        </p>
      ) : null}
      {error ? <small className="poll-err">{error}</small> : null}
    </div>
  );
}
