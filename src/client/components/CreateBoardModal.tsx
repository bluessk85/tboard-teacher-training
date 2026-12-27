import { FormEvent, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { boardFormatLabel, findBoardTheme, type Board, type BoardFormat } from "@shared/types";
import type { AiBoardDesign } from "@shared/aiTypes";
import { BOARD_STARTERS } from "@shared/board-starters";
import { BOARD_TEMPLATES } from "@shared/boardTemplates";
import { api } from "../lib/api";
import { useModalChrome } from "../lib/useModalChrome";
import { FormatThumb } from "./FormatThumb";
import "../styles/ai-classroom.css";

export function BoardTemplatePicker({
  format,
  onFormatChange,
  labelledBy,
}: {
  readonly format: BoardFormat;
  readonly onFormatChange: (v: BoardFormat) => void;
  readonly labelledBy?: string;
}) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!(e.target instanceof HTMLElement) || e.target.getAttribute("role") !== "radio") {
      return;
    }
    const i = BOARD_TEMPLATES.findIndex((t) => t.id === format);
    if (i < 0) return;
    const cols = window.matchMedia("(max-width: 800px)").matches ? 2 : 3;
    let next = i;
    switch (e.key) {
      case "ArrowRight":
        next = (i + 1) % BOARD_TEMPLATES.length;
        break;
      case "ArrowLeft":
        next = (i - 1 + BOARD_TEMPLATES.length) % BOARD_TEMPLATES.length;
        break;
      case "ArrowDown":
        next = (i + cols) % BOARD_TEMPLATES.length;
        break;
      case "ArrowUp":
        next = (i - cols + BOARD_TEMPLATES.length) % BOARD_TEMPLATES.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = BOARD_TEMPLATES.length - 1;
        break;
      default:
        return;
    }
    const tpl = BOARD_TEMPLATES[next];
    if (!tpl) return;
    e.preventDefault();
    onFormatChange(tpl.id);
    const btn = e.currentTarget.querySelector<HTMLButtonElement>(`[data-format="${tpl.id}"]`);
    btn?.focus();
  }

  return (
    <div
      className="tpl-grid"
      role="radiogroup"
      aria-label={labelledBy ? undefined : "보드 모양"}
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
    >
      {BOARD_TEMPLATES.map((tpl) => {
        const selected = tpl.id === format;
        return (
          <button
            key={tpl.id}
            type="button"
            role="radio"
            aria-checked={selected}
            data-format={tpl.id}
            className={`tpl-card${selected ? " selected" : ""}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onFormatChange(tpl.id)}
          >
            <span className="tpl-stage">
              <FormatThumb format={tpl.id} />
            </span>
            <strong>{tpl.label}</strong>
            <span className="tpl-hint">{tpl.hint}</span>
          </button>
        );
      })}
      <style>{createBoardCss}</style>
    </div>
  );
}

export function CreateBoardModal({
  title,
  format,
  starterId,
  creating,
  createError,
  onTitleChange,
  onFormatChange,
  onStarterChange,
  onAiBoardCreated,
  onClose,
  onSubmit,
}: {
  title: string;
  format: BoardFormat;
  /** null = blank board (format picker shown). */
  starterId: string | null;
  creating: boolean;
  createError: string;
  onTitleChange: (v: string) => void;
  onFormatChange: (v: BoardFormat) => void;
  onStarterChange: (id: string | null) => void;
  onAiBoardCreated?: (board: Board) => void;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
}) {
  const [mode, setMode] = useState<"blank" | "starter" | "ai">(starterId ? "starter" : "blank");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiDesign, setAiDesign] = useState<AiBoardDesign | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const busy = creating || aiBusy;
  const close = () => { if (!busy) onClose(); };

  async function handleAiPreview() {
    if (!aiPrompt.trim()) {
      setAiError("수업 주제나 활동 내용을 한 줄 이상 입력해 주세요.");
      return;
    }
    setAiError(null);
    setAiBusy(true);
    try {
      const res = await api.aiDesignBoard({ prompt: aiPrompt.trim(), createNow: false });
      setAiDesign(res.design);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 수업 설계에 실패했습니다.");
    } finally {
      setAiBusy(false);
    }
  }

  async function handleAiCreate() {
    if (aiBusy || !aiDesign) {
      setAiError("먼저 설계 미리보기를 확인해 주세요.");
      return;
    }
    setAiError(null);
    setAiBusy(true);
    try {
      const res = await api.aiDesignBoard({
        design: aiDesign,
        createNow: true,
      });
      if (res.board && onAiBoardCreated) {
        onAiBoardCreated(res.board);
      } else {
        onClose();
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 보드 생성에 실패했습니다.");
    } finally {
      setAiBusy(false);
    }
  }
  const { containerRef } = useModalChrome({
    onClose: close,
    initialFocusRef: titleInputRef,
  });
  const selectedStarter = starterId
    ? BOARD_STARTERS.find((s) => s.id === starterId)
    : null;
  const selectedStarterIndex = BOARD_STARTERS.findIndex((s) => s.id === starterId);

  function onStarterKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!(e.target instanceof HTMLElement) || e.target.getAttribute("role") !== "option") {
      return;
    }
    const options = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    );
    const focusedIndex = options.indexOf(document.activeElement as HTMLButtonElement);
    const currentIndex = focusedIndex >= 0 ? focusedIndex : Math.max(0, selectedStarterIndex);
    let nextIndex: number;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (currentIndex + 1) % options.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (currentIndex - 1 + options.length) % options.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = options.length - 1;
        break;
      default:
        return;
    }
    const nextId = BOARD_STARTERS[nextIndex]?.id;
    if (nextId === undefined) return;
    e.preventDefault();
    onStarterChange(nextId);
    options[nextIndex]?.focus();
  }

  return (
    <div className="modal-backdrop" onClick={close}>
      <form
        ref={containerRef as RefObject<HTMLFormElement>}
        className="panel modal form-stack create-board-modal"
        role="dialog"
        aria-modal="true"
        aria-busy={busy}
        aria-labelledby="dashboard-create-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          if (busy) {
            e.preventDefault();
          } else if (mode === "ai") {
            e.preventDefault();
            void handleAiCreate();
          } else if (mode === "starter" && !starterId) {
            e.preventDefault();
          } else {
            onSubmit(e);
          }
        }}
      >
        <h2 id="dashboard-create-title">새 보드</h2>
        {mode !== "ai" ? (
          <div className="field">
            <label htmlFor="dashboard-create-board-title">제목</label>
            <input
              id="dashboard-create-board-title"
              ref={titleInputRef}
              value={title}
              disabled={creating}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder="보드 이름"
              autoComplete="off"
            />
          </div>
        ) : null}
        <div className="create-board-modes" role="group" aria-label="보드 시작 방식">
          <button className="btn secondary" type="button" disabled={busy} aria-pressed={mode === "blank"}
            onClick={() => { setMode("blank"); onStarterChange(null); }}>빈 보드</button>
          <button className="btn secondary" type="button" disabled={busy} aria-pressed={mode === "starter"}
            onClick={() => setMode("starter")}>시작 템플릿</button>
          <button className="btn secondary" type="button" disabled={busy} aria-pressed={mode === "ai"}
            onClick={() => { setMode("ai"); onStarterChange(null); }}>AI 수업 설계</button>
        </div>
        <div className="create-board-content">
          {mode === "ai" ? (
            <div className="ai-panel-box">
              <div className="ai-prompt-row">
                <label htmlFor="dashboard-ai-lesson-prompt">수업 주제 한 줄 입력</label>
                <textarea
                  id="dashboard-ai-lesson-prompt"
                  value={aiPrompt}
                  maxLength={400}
                  onChange={(e) => { setAiPrompt(e.target.value); setAiDesign(null); setAiError(null); }}
                  placeholder="예: 초6 과학 식물의 구조, 6모둠 실험 결과 발표와 동료 피드백"
                  disabled={aiBusy}
                />
                <div className="ai-example-chips">
                  {[
                    "초6 과학 식물의 구조, 6모둠 실험 발표",
                    "초5 국어 스마트폰 사용 찬반 토론",
                    "초4 사회 우리 고장 문화유산 조사",
                  ].map((example) => (
                    <button
                      key={example}
                      type="button"
                      className="ai-example-chip"
                      disabled={aiBusy}
                      onClick={() => {
                        setAiPrompt(example);
                        setAiDesign(null);
                      }}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={aiBusy || !aiPrompt.trim()}
                  onClick={() => void handleAiPreview()}
                >
                  {aiBusy ? "AI 설계 중…" : aiDesign ? "다시 설계" : "설계 미리보기"}
                </button>
              </div>
              {aiError ? <p className="ai-inline-error" role="alert">{aiError}</p> : null}
              {aiDesign ? (
                <div className="ai-preview-card">
                  <div className="ai-preview-head">
                    <strong>{aiDesign.title}</strong>
                    <span className="ai-pill">{boardFormatLabel(aiDesign.format)}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: "var(--text-sm, 0.84rem)", color: "var(--muted)" }}>
                    {aiDesign.description}
                  </p>
                  {aiDesign.sections.length > 0 ? (
                    <div className="ai-preview-meta">
                      {aiDesign.sections.map((sec) => (
                        <span key={sec} className="ai-pill">{sec}</span>
                      ))}
                    </div>
                  ) : null}
                  <strong>{aiDesign.guidePost.title}</strong>
                  <p className="ai-text-result">{aiDesign.guidePost.body}</p>
                  {aiDesign.rubric.length > 0 ? (
                    <div>
                      <strong>게시물에서 살펴볼 기준</strong>
                      <ul>{aiDesign.rubric.map((item) => <li key={item}>{item}</li>)}</ul>
                    </div>
                  ) : null}
                  <small>이대로 만들면 링크를 아는 사람이 접근할 수 있는 공개 보드로 생성돼요.</small>
                </div>
              ) : null}
            </div>
          ) : mode === "starter" ? (
            <div className="field">
              <span id="dashboard-starter-label" className="tpl-legend">시작 템플릿</span>
              <div className="starter-picker" role="listbox" aria-labelledby="dashboard-starter-label" onKeyDown={onStarterKeyDown}>
                {BOARD_STARTERS.map((s, i) => {
                  const theme = s.wallpaper ? findBoardTheme(s.wallpaper) : undefined;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="option"
                      aria-selected={starterId === s.id}
                      tabIndex={starterId === s.id || (!starterId && i === 0) ? 0 : -1}
                      className={`starter-card${starterId === s.id ? " selected" : ""}`}
                      onClick={() => onStarterChange(s.id)}
                    >
                      {theme ? (
                        <span
                          className="starter-swatch"
                          aria-hidden="true"
                          style={{
                            backgroundColor: theme.backgroundColor,
                            backgroundImage: theme.backgroundImage,
                            ...(theme.backgroundSize
                              ? { backgroundSize: theme.backgroundSize }
                              : {}),
                          }}
                        />
                      ) : null}
                      <strong>{s.label}</strong>
                      <span>{s.description}</span>
                      <em>{boardFormatLabel(s.format)}</em>
                    </button>
                  );
                })}
              </div>
              {selectedStarter ? (
                <p className="starter-hint">{selectedStarter.label} · {boardFormatLabel(selectedStarter.format)} — 예시 글과 섹션이 함께 만들어집니다.</p>
              ) : null}
            </div>
          ) : (
            <div className="field tpl-field">
              <span className="tpl-legend" id="dashboard-create-format-label">
                보드 모양
              </span>
              <BoardTemplatePicker
                format={format}
                onFormatChange={onFormatChange}
                labelledBy="dashboard-create-format-label"
              />
            </div>
          )}
        </div>
        {mode !== "ai" && createError ? <p className="error" role="alert">{createError}</p> : null}
        <div className="modal-actions">
          <button className="btn secondary" type="button" disabled={busy} onClick={close}>
            취소
          </button>
          <button
            className="btn"
            type="submit"
            disabled={
              busy ||
              (mode === "starter" && !starterId) ||
              (mode === "ai" && !aiDesign)
            }
          >
            {busy ? "처리 중…" : mode === "ai" ? "이 설계로 보드 만들기" : "보드 만들기"}
          </button>
        </div>
        <style>{createBoardCss}</style>
      </form>
    </div>
  );
}

const createBoardCss = `
  form.create-board-modal {
    width: min(700px, 100%);
    gap: 0.7rem;
    max-height: min(90vh, 90dvh);
  }
  .create-board-modal > :not(.create-board-content) { flex: 0 0 auto; }
  .create-board-content { overflow: auto; min-height: 0; padding: 0.2rem; margin: -0.2rem; overscroll-behavior: contain; }
  .create-board-modes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.35rem; }
  .create-board-modes [aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); border-color: var(--accent); }
  .create-board-modal .modal-actions { margin-top: 0; padding-top: 0.65rem; }
  .tpl-legend {
    font-size: var(--text-sm);
    color: var(--muted);
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  .tpl-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
  }
  .tpl-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.2rem;
    text-align: start;
    min-width: 0;
    min-height: 2.75rem;
    padding: 0.35rem 0.4rem 0.42rem;
    border: 1px solid rgba(28,25,23,0.12);
    border-radius: 14px;
    background: var(--box);
    color: inherit;
    cursor: pointer;
    font: inherit;
    box-shadow: none;
    touch-action: manipulation;
  }
  .tpl-card:hover { border-color: rgba(15,118,110,0.35); }
  .tpl-card.selected {
    border-color: rgba(15,118,110,0.55);
    background: var(--accent-soft);
    box-shadow: 0 0 0 2px rgba(15,118,110,0.18);
  }
  .tpl-card:focus-visible { outline: none; box-shadow: var(--focus-ring); }
  .tpl-card.selected:focus-visible { box-shadow: var(--focus-ring); }
  .tpl-stage {
    position: relative;
    display: block;
    flex: none;
    width: 100%;
    aspect-ratio: 200 / 96;
    border-radius: 10px;
    background: var(--stage);
    overflow: hidden;
  }
  .tpl-card .format-thumb { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .tpl-card strong {
    font-size: var(--text-base);
    font-weight: 700;
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;
  }
  .tpl-hint {
    color: var(--muted);
    font-size: var(--text-xs);
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .starter-picker {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 0.5rem;
  }
  .starter-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
    text-align: left;
    padding: 0.7rem 0.75rem;
    border: 1px solid rgba(28,25,23,0.1);
    border-radius: 12px;
    background: rgba(255,253,249,0.9);
    font: inherit;
    cursor: pointer;
    min-height: 5.5rem;
    transition: border-color 0.15s, box-shadow 0.15s, background 0.15s;
  }
  .starter-card:hover {
    border-color: rgba(15,118,110,0.35);
    background: #fff;
  }
  .starter-card.selected {
    border-color: rgba(15,118,110,0.55);
    background: var(--accent-soft);
    box-shadow: 0 0 0 2px rgba(15,118,110,0.15);
  }
  .starter-card:focus-visible {
    outline: none;
    border-color: rgba(15,118,110,0.55);
    box-shadow: var(--focus-ring);
  }
  .starter-swatch {
    width: 100%;
    height: 1.1rem;
    border-radius: 8px;
    border: 1px solid rgba(28,25,23,0.1);
    margin-bottom: 0.15rem;
  }
  .starter-card strong {
    font-size: var(--text-base);
    font-weight: 700;
    color: var(--ink);
  }
  .starter-card span {
    font-size: var(--text-sm);
    color: var(--muted);
    line-height: 1.3;
  }
  .starter-card em {
    font-style: normal;
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--accent);
    margin-top: auto;
  }
  .starter-hint {
    margin: 0;
    font-size: var(--text-base);
    color: var(--muted);
    line-height: 1.4;
  }
  @media (max-width: 800px) {
    .tpl-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .create-board-modal .tpl-card { min-height: 5rem; }
  }
`;
