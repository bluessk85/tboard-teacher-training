import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import QRCode from "qrcode";
import type { Board, Post, Section } from "@shared/types";
import { boardToMarkdown } from "@shared/exportBoard";
import {
  downloadAttachmentZip,
  downloadAuthorsCsv,
  downloadBoardPng,
  downloadPostsExcel,
} from "../lib/exportBoard";
import {
  asGuestRole,
  asVisibility,
  guestRoleCanWrite,
  isBoardFrozen,
  isEditShareEnabled,
  isViewShareEnabled,
  resolveGuestCanComment,
  resolveGuestCanWrite,
} from "@shared/boardAccess";
import { boardSharePath } from "@shared/utils";
import { api } from "../lib/api";
import { writeClipboard } from "../lib/clipboard";
import { useModalChrome } from "../lib/useModalChrome";
import {
  AI_BRIEF_PURPOSES,
  buildAiBrief,
  type AiBriefPurpose,
} from "../lib/aiBrief";
import { Icon } from "./Icon";

const AI_PROVIDERS = [
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "claude", label: "Claude", url: "https://claude.ai/" },
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com/" },
] as const;

type Props = {
  board: Board;
  sections?: Section[];
  posts?: Post[];
  isOwner: boolean;
  onClose: () => void;
  onOpenPrint?: () => void;
  onExportCsv?: () => void;
  onExportJson?: () => void;
  onBoardUpdated?: (board: Board) => void;
  /** Owner-only classroom roster / submission check. */
  onOpenSubmission?: () => void;
};

type ShareTab = "view" | "edit" | "class";

const SHARE_TABS: readonly { id: ShareTab; label: string }[] = [
  { id: "view", label: "보기만" },
  { id: "edit", label: "참여" },
  { id: "class", label: "개별 제출" },
];

export function getShareLinkDetails(board: Board, tab: ShareTab) {
  const guestRole = asGuestRole(board.guestRole);
  const { settings, visibility } = board;
  const editEnabled = isEditShareEnabled(settings, guestRole);
  if (tab === "view") {
    const enabled = isViewShareEnabled(settings);
    return {
      enabled, label: "보기 전용",
      description: enabled ? "보드를 볼 수 있지만 새 글이나 댓글은 쓸 수 없어요." : "보기 공유가 꺼져 있어요.",
    };
  }
  if (tab === "class") {
    const enabled = editEnabled && guestRoleCanWrite(guestRole);
    return {
      enabled, label: "개별 제출",
      description: !enabled
        ? "참여 공유와 게스트 글쓰기 권한이 필요해요."
        : isBoardFrozen(settings)
          ? "참여가 잠겨 있어 지금은 제출할 수 없어요."
          : "블라인드 제출이에요. 학생은 자기 글만 볼 수 있어요.",
    };
  }
  const access = { isOwner: false, visibility, guestRole, settings, shareMode: "edit" as const };
  return {
    enabled: editEnabled, label: "참여",
    description: !editEnabled
      ? "참여 공유가 꺼져 있어요."
      : isBoardFrozen(settings)
        ? "참여가 잠겨 있어 지금은 새 글이나 댓글을 쓸 수 없어요."
        : resolveGuestCanWrite(access)
          ? (settings.requireApproval || guestRole === "moderator"
            ? "새 글은 교사가 승인한 뒤 다른 학생에게 보여요." : "새 글을 쓰고 자기 글을 수정할 수 있어요.")
          : resolveGuestCanComment(access) ? "새 글은 못 쓰고 댓글만 달 수 있어요." : "새 글이나 댓글은 쓸 수 없어요.",
  };
}

function ShareQrDialog({ title, label, url, onClose }: {
  title: string; label: string; url: string; onClose: () => void;
}) {
  const [image, setImage] = useState("");
  const [failed, setFailed] = useState(false);
  const { containerRef } = useModalChrome({ onClose });
  useEffect(() => {
    let current = true;
    void QRCode.toDataURL(url, { margin: 4, width: 360 })
      .then((data) => { if (current) setImage(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [url]);
  return (
    <div className="qr-stage-overlay" onClick={onClose}>
      <div ref={containerRef as RefObject<HTMLDivElement>} className="qr-stage-card" role="dialog"
        aria-modal="true" aria-labelledby="share-qr-title" onClick={(e) => e.stopPropagation()}>
        <div className="qr-stage-top">
          <span className="qr-stage-badge">{label} QR</span>
          <button className="btn secondary share-close" type="button" aria-label="큰 QR 닫기" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <h3 id="share-qr-title">{title}</h3>
        <p className="qr-stage-sub">카메라로 QR을 찍거나 아래 주소를 열어 주세요.</p>
        {image ? <img src={image} alt={`${label} 링크 QR 코드`} width={320} height={320} className="qr-stage-img" />
          : failed ? <p className="warn" role="alert">QR을 만들지 못했어요. 아래 주소를 써 주세요.</p>
          : <div className="qr-stage-loading" role="status">QR 준비 중…</div>}
        <code className="qr-stage-url">{url}</code>
      </div>
    </div>
  );
}

export function ShareModal({
  board,
  sections = [],
  posts = [],
  isOwner,
  onClose,
  onOpenPrint,
  onExportCsv,
  onExportJson,
  onBoardUpdated,
  onOpenSubmission,
}: Props) {
  const [tab, setTab] = useState<ShareTab>("view");
  const [qrStage, setQrStage] = useState(false);
  const [moreExports, setMoreExports] = useState(false);
  const [aiPurpose, setAiPurpose] = useState<AiBriefPurpose>("summary");
  const [aiAnonymize, setAiAnonymize] = useState(true);
  const [aiSectionId, setAiSectionId] = useState("all");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [copyError, setCopyError] = useState("");
  const [exportError, setExportError] = useState("");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const qrButtonRef = useRef<HTMLButtonElement>(null);

  const visibility = asVisibility(board.visibility);
  const guestRole = asGuestRole(board.guestRole);
  const viewEnabled = isViewShareEnabled(board.settings);
  const editEnabled = isEditShareEnabled(board.settings, guestRole);
  const active = getShareLinkDetails(board, tab);
  const showingQr = qrStage && active.enabled;
  const { containerRef } = useModalChrome({ onClose, trapActive: !showingQr });

  // Always percent-encode slug — Google Classroom rejects raw Hangul paths
  const viewUrl = useMemo(
    () => `${location.origin}${boardSharePath(board.slug, "view")}`,
    [board.slug],
  );
  const editUrl = useMemo(
    () => `${location.origin}${boardSharePath(board.slug, "edit")}`,
    [board.slug],
  );
  const submitUrl = useMemo(
    () => `${location.origin}${boardSharePath(board.slug, "submit")}`,
    [board.slug],
  );
  const embedCode = useMemo(
    () =>
      `<iframe src="${location.origin}${boardSharePath(board.slug, "view", "embed")}" width="100%" height="600" style="border:0;border-radius:12px" allow="clipboard-write"></iframe>`,
    [board.slug],
  );

  const sortedSections = useMemo(
    () => [...sections].sort((a, b) => a.position - b.position),
    [sections],
  );

  const activeUrl =
    tab === "view" ? viewUrl : tab === "edit" ? editUrl : submitUrl;

  function selectTab(next: ShareTab) {
    setCopyError("");
    setTab(next);
  }

  function closeQr() {
    setQrStage(false);
    window.requestAnimationFrame(() => qrButtonRef.current?.focus());
  }

  async function copy(text: string, label: string) {
    setCopyError("");
    try {
      await writeClipboard(text);
      setCopied(label);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
      setCopyError(
        "복사하지 못했습니다. 브라우저 클립보드 권한을 확인하거나 표시된 내용을 직접 선택해 복사하세요.",
      );
    }
  }

  function aiBriefText() {
    return buildAiBrief({ board, sections, posts }, aiPurpose, {
      anonymize: aiAnonymize,
      sectionId: aiSectionId === "all" ? null : aiSectionId,
    });
  }

  function copyAiBrief() {
    void copy(aiBriefText(), "ai-brief");
  }

  function onTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const currentIndex = SHARE_TABS.findIndex((item) => item.id === tab);
    let nextIndex: number;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (currentIndex + 1) % SHARE_TABS.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (currentIndex - 1 + SHARE_TABS.length) % SHARE_TABS.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = SHARE_TABS.length - 1;
        break;
      default:
        return;
    }
    const next = SHARE_TABS[nextIndex];
    if (!next) return;
    e.preventDefault();
    selectTab(next.id);
    tabRefs.current[nextIndex]?.focus();
  }

  async function toggleEditShare(enabled: boolean) {
    if (!isOwner) return;
    setCopyError("");
    setBusy(true);
    try {
      const { board: next } = await api.updateBoard(board.id, {
        settings: {
          ...board.settings,
          editShareEnabled: enabled,
        },
        // Enabling edit share: only bump pure reader → writer for default-link compat.
        // Preserve commenter (and moderator) — never force writer over commenter.
        // Disabling: keep guestRole as-is; only flip editShareEnabled.
        ...(enabled && guestRole === "reader" ? { guestRole: "writer" } : {}),
      });
      onBoardUpdated?.(next);
    } catch {
      setCopyError("공유 설정을 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <div className="modal-backdrop share-backdrop" onClick={onClose} inert={showingQr}>
      <div
        ref={containerRef as RefObject<HTMLDivElement>}
        className="panel modal share-modal form-stack"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="share-heading">
          <div>
            <h2 id="share-modal-title">수업 공유</h2>
            <p>{board.title}</p>
          </div>
          <button className="share-close btn secondary" type="button" aria-label="닫기" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>

        <div
          className="share-tabs share-tabs-3"
          role="tablist"
          aria-label="공유 대상"
          onKeyDown={onTabKeyDown}
        >
          {SHARE_TABS.map((item, index) => (
            <button
              key={item.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              id={`share-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={tab === item.id ? `share-panel-${item.id}` : undefined}
              tabIndex={tab === item.id ? 0 : -1}
              className={tab === item.id ? "on" : ""}
              onClick={() => selectTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="share-pane" role="tabpanel" id={`share-panel-${tab}`}
          aria-labelledby={`share-tab-${tab}`} tabIndex={0}>
          <div className="share-mode-note">
            <strong>{active.label} 링크</strong>
            <p className={active.enabled ? "desc" : "warn"}>{active.description}</p>
            {active.enabled && visibility === "private" ? (
              <p className="hint">비공개 보드도 이 공유 링크로 열려요. 필요한 사람에게만 전달하세요.</p>
            ) : null}
            {active.enabled && visibility === "password" ? (
              <p className="hint">학생이 링크를 열 때 보드 비밀번호가 필요해요.</p>
            ) : null}
          </div>
          <div className="share-quick" role="group" aria-label={`${active.label} 링크 공유`}>
            <button className="btn" type="button" disabled={!active.enabled || busy}
              onClick={() => void copy(activeUrl, tab)}>
              <Icon name="link" size={20} /><span>{copied === tab ? "복사됨" : "링크 복사"}</span>
            </button>
            <button ref={qrButtonRef} className="btn secondary" type="button" disabled={!active.enabled || busy}
              aria-haspopup="dialog" onClick={() => setQrStage(true)}>
              <Icon name="qr" size={20} /><span>큰 QR</span>
            </button>
          </div>
          {active.enabled ? (
            <div className="field share-current-url">
              <label htmlFor="share-current-url">공유 주소</label>
              <div className="row"><input id="share-current-url" readOnly value={activeUrl} /></div>
            </div>
          ) : null}
          <p className="share-live" role="status" aria-live="polite">
            {copied ? "클립보드에 복사했습니다." : ""}
          </p>
          {copyError ? (
            <p className="warn share-copy-error" role="alert">
              {copyError}
            </p>
          ) : null}

          {tab === "view" ? (
            <>
              {viewEnabled ? (
                <details className="share-embed">
                  <summary>웹페이지에 넣기</summary>
                  <div className="field">
                    <label htmlFor="share-embed-code">보기 전용 코드</label>
                    <textarea id="share-embed-code" readOnly rows={3} value={embedCode} />
                    <button className="btn secondary" type="button" onClick={() => void copy(embedCode, "embed")}>
                      {copied === "embed" ? "복사됨" : "코드 복사"}
                    </button>
                  </div>
                </details>
              ) : null}
            </>
          ) : null}

          {tab === "edit" ? (
            <>
              {isOwner ? (
                <><label className="toggle">
                  <input
                    type="checkbox"
                    checked={editEnabled}
                    disabled={busy}
                    onChange={(e) => void toggleEditShare(e.target.checked)}
                  />
                  참여 공유 허용
                </label>
                {!editEnabled && guestRole === "reader" ? (
                  <p className="hint">켜면 보기만 하던 게스트도 글을 쓸 수 있어요.</p>
                ) : null}</>
              ) : null}
            </>
          ) : null}

          {tab === "class" ? (
            <>
              {isOwner && onOpenSubmission ? (
                <button
                  type="button"
                  className="btn secondary share-submission-open"
                  aria-haspopup="dialog"
                  onClick={() => {
                    onOpenSubmission();
                    onClose();
                  }}
                >
                  제출 현황·미제출 체크
                </button>
              ) : null}
              {editEnabled && sortedSections.length > 0 ? (
                <div className="field">
                  <span className="field-label">모둠(섹션) 링크</span>
                  <p className="hint">모둠별 참여 링크는 해당 섹션만 열어요.</p>
                  <ul className="breakout-list">
                    {sortedSections.map((section) => {
                      const url = `${location.origin}${boardSharePath(board.slug, "edit", "b", section.id)}`;
                      return (
                        <li key={section.id}>
                          <span>{section.title}</span>
                          <button className="btn secondary" type="button"
                            aria-label={`${section.title} 링크 복사`} onClick={() => void copy(url, `sec-${section.id}`)}>
                            {copied === `sec-${section.id}` ? "복사됨" : "복사"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <section className="share-export" aria-labelledby="share-export-title">
          <div className="share-export-heading">
            <h3 id="share-export-title">내보내기</h3>
            <p>수업 자료나 기록으로 저장할 형식을 고르세요.</p>
          </div>
          {exportError ? (
            <p className="warn" role="alert">
              {exportError}
            </p>
          ) : null}
          <div className="share-export-actions">
            {onOpenPrint ? (
              <button className="btn secondary" type="button" onClick={onOpenPrint} aria-haspopup="dialog">
                <Icon name="print" size={18} />PDF / 인쇄
              </button>
            ) : null}
            {isOwner ? (
              <>
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => downloadPostsExcel(board.slug, posts)}
                >
                  Excel
                </button>
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => downloadAuthorsCsv(board.slug, posts)}
                >
                  참여자
                </button>
              </>
            ) : null}
            <button
              className="btn secondary"
              type="button"
              onClick={() =>
                void copy(
                  boardToMarkdown({ title: board.title, sections, posts }),
                  "md",
                )
              }
            >
              {copied === "md" ? "복사됨" : "마크다운 복사"}
            </button>
            <button
              className="btn ghost share-export-more-toggle"
              type="button"
              aria-expanded={moreExports}
              onClick={() => setMoreExports((v) => !v)}
            >
              {moreExports ? "접기" : "더 많은 형식"}
            </button>
          </div>
          {moreExports ? (
            <div className="share-export-actions share-export-extra">
              {visibility === "public" ? (
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() =>
                    void copy(
                      `${location.origin}/api/boards/${encodeURIComponent(board.slug)}/feed`,
                      "feed",
                    )
                  }
                >
                  {copied === "feed" ? "복사됨" : "피드 주소"}
                </button>
              ) : (
                <p className="hint">비공개·비밀번호 보드는 구독 주소가 열리지 않습니다.</p>
              )}
              {isOwner ? (
                <>
                  {onExportCsv ? <button className="btn secondary" type="button" onClick={onExportCsv}>CSV</button> : null}
                  {onExportJson ? <button className="btn secondary" type="button" onClick={onExportJson}>JSON</button> : null}
                  <button
                    className="btn secondary"
                    type="button"
                    onClick={() => downloadBoardPng(board.title, board.slug, posts)}
                  >
                    이미지
                  </button>
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setExportError("");
                      setBusy(true);
                      void downloadAttachmentZip(board.slug, posts)
                        .catch((err: unknown) =>
                          setExportError(err instanceof Error ? err.message : "파일 묶음 실패"),
                        )
                        .finally(() => setBusy(false));
                    }}
                  >
                    파일 묶음
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </section>

        {isOwner ? (
          <section className="share-ai" aria-labelledby="share-ai-title">
            <div className="share-ai-heading">
              <h3 id="share-ai-title">AI 수업 정리·평가 브리프</h3>
              <p>보드 제목·섹션·학생별 포스트·댓글을 목적에 맞는 프롬프트로 복사합니다.</p>
            </div>
            <div className="field">
              <label htmlFor="share-ai-purpose">만들 자료</label>
              <select
                id="share-ai-purpose"
                value={aiPurpose}
                onChange={(event) => setAiPurpose(event.target.value as AiBriefPurpose)}
              >
                {AI_BRIEF_PURPOSES.map((purpose) => (
                  <option key={purpose.id} value={purpose.id}>
                    {purpose.label}
                  </option>
                ))}
              </select>
              <small className="hint">
                {AI_BRIEF_PURPOSES.find((purpose) => purpose.id === aiPurpose)?.hint}
              </small>
            </div>
            <div className="field">
              <label htmlFor="share-ai-scope">포함 범위</label>
              <select
                id="share-ai-scope"
                value={aiSectionId}
                onChange={(event) => setAiSectionId(event.target.value)}
              >
                <option value="all">전체 보드</option>
                {sortedSections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.title || "제목 없는 섹션"}
                  </option>
                ))}
              </select>
              <small className="hint">
                섹션을 고르면 그 섹션의 포스트·댓글만 세고 익명 번호를 매깁니다.
              </small>
            </div>
            <label className="share-ai-anon">
              <input
                type="checkbox"
                checked={aiAnonymize}
                onChange={(event) => setAiAnonymize(event.target.checked)}
              />
              <span>
                <strong>학생 이름 익명화</strong>
                <small className="hint">
                  같은 학생의 포스트·댓글을 묶어 학생 1, 학생 2…로 바꿉니다. 기본 켜짐.
                </small>
              </span>
            </label>
            <button type="button" className="btn share-ai-copy" onClick={copyAiBrief}>
              {copied === "ai-brief" ? "브리프 복사됨" : "AI 수업 정리·평가 브리프 복사"}
            </button>
            <div className="share-ai-providers" aria-label="AI에서 열기">
              {AI_PROVIDERS.map((provider) => (
                <a
                  key={provider.id}
                  className="btn secondary"
                  href={provider.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="브리프를 복사하고 새 탭에서 엽니다"
                  onClick={() => void copy(aiBriefText(), `ai-${provider.id}`)}
                >
                  {copied === `ai-${provider.id}` ? "복사됨" : provider.label}
                </a>
              ))}
            </div>
            <small className="hint">
              AI 링크는 브리프를 복사한 뒤 새 탭을 엽니다. 붙여 넣어 사용하세요. 학생 원문은 자료로만 구분되며, 결과는 교사가 검토해야 합니다.
            </small>
          </section>
        ) : null}

        <style>{`
          .share-backdrop { place-items: stretch end; padding: 0.75rem; background: rgba(28,25,23,0.22); }
          .share-modal {
            width: min(410px, calc(100vw - 1.5rem)); max-height: 100%; border-radius: 16px;
            align-content: start; overscroll-behavior: contain; min-width: 0;
          }
          .share-heading { display: flex; justify-content: space-between; gap: 0.65rem; align-items: start; }
          .share-heading p { overflow-wrap: anywhere; }
          .share-close.btn {
            flex: 0 0 auto;
            padding: 0;
            width: var(--control-h);
            height: var(--control-h);
            min-height: var(--control-h);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            line-height: 1;
          }
          .qr-stage-overlay {
            position: fixed;
            inset: 0;
            z-index: 90;
            background: rgba(28, 25, 23, 0.72);
            backdrop-filter: blur(6px);
            display: grid;
            place-items: center;
            overflow: auto;
            padding: 1rem;
          }
          .qr-stage-card {
            width: min(520px, 100%);
            background: #fff;
            border-radius: 24px;
            padding: clamp(0.9rem, 4vw, 1.75rem);
            box-shadow: 0 24px 64px rgba(0, 0, 0, 0.28);
            display: grid;
            justify-items: center;
            text-align: center;
            gap: 0.7rem;
          }
          .qr-stage-top {
            width: 100%;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 0.5rem;
          }
          .qr-stage-badge {
            display: inline-flex;
            align-items: center;
            padding: 0.32rem 0.78rem;
            border-radius: 999px;
            background: var(--accent-soft);
            color: var(--accent);
            font-size: 0.84rem;
            font-weight: 700;
          }
          .qr-stage-card h3 {
            margin: 0;
            font-size: clamp(1.35rem, 3vw, 1.85rem);
            letter-spacing: -0.02em;
            color: var(--ink);
          }
          .qr-stage-sub {
            margin: 0;
            color: var(--muted);
            font-size: 0.95rem;
          }
          .qr-stage-img {
            width: min(320px, 72vw);
            height: auto;
            border-radius: 16px;
            border: 1px solid rgba(28, 25, 23, 0.08);
            background: #fff;
            padding: 0.4rem;
          }
          .qr-stage-loading {
            width: min(240px, 60vw);
            aspect-ratio: 1;
            display: grid;
            place-items: center;
            color: var(--muted);
          }
          .qr-stage-url {
            font-size: 0.82rem;
            color: var(--muted);
            background: rgba(28, 25, 23, 0.05);
            padding: 0.42rem 0.78rem;
            border-radius: 10px;
            max-width: 100%;
            overflow-wrap: anywhere;
          }
          .share-export-more-toggle { font-size: 0.84rem; }
          .share-export-extra { padding-top: 0.2rem; }
          .share-mode-note { display: grid; gap: 0.25rem; }
          .share-mode-note .hint { margin: 0; }
          .share-quick { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5rem; }
          .share-embed summary { min-height: var(--control-h); padding-block: 0.65rem; cursor: pointer; }
          .share-embed .field { padding-top: 0.35rem; }
          .share-quick .btn {
            display: inline-flex;
            flex-direction: row;
            align-items: center;
            justify-content: center;
            gap: 0.25rem;
            height: var(--control-h);
            min-height: var(--control-h);
            padding: 0.35rem 0.25rem;
            font-size: var(--text-sm);
            line-height: 1.2;
            white-space: nowrap;
            border-radius: 10px;
          }
          .share-quick .btn .icon {
            width: 1rem;
            height: 1rem;
            flex: 0 0 auto;
          }
          .share-heading p { margin: 0; color: var(--muted); font-size: var(--text-sm); line-height: 1.45; }
          .share-tabs {
            display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem;
            background: rgba(28,25,23,0.06); padding: 0.25rem; border-radius: 999px;
          }
          .share-tabs-3 { grid-template-columns: 1fr 1fr 1fr; }
          .share-tabs button {
            min-height: var(--control-h);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            border: none; background: transparent; border-radius: 999px;
            padding: 0.45rem 0.2rem; font: inherit; font-size: var(--text-sm);
            font-weight: 700; line-height: 1.2; white-space: nowrap;
            cursor: pointer; color: var(--muted); touch-action: manipulation;
          }
          .share-tabs button.on { background: white; color: var(--ink); box-shadow: 0 4px 12px rgba(28,25,23,0.08); }
          .share-tabs button:focus-visible { outline: none; box-shadow: var(--focus-ring); }
          .share-tabs button.on:focus-visible { box-shadow: var(--focus-ring); }
          .share-live {
            position: absolute;
            width: 1px;
            height: 1px;
            padding: 0;
            margin: -1px;
            overflow: hidden;
            clip: rect(0, 0, 0, 0);
            white-space: nowrap;
            border: 0;
          }
          .share-pane { display: grid; gap: 0.75rem; }
          .share-pane:focus-visible { outline: none; box-shadow: var(--focus-ring); border-radius: var(--radius-xs); }
          .field-label {
            font-size: var(--text-sm);
            color: var(--muted);
            font-weight: 700;
            letter-spacing: 0.02em;
            line-height: 1.3;
          }
          .desc { margin: 0; color: var(--muted); font-size: var(--text-base); line-height: 1.45; }
          .hint { margin: 0.35rem 0 0; color: var(--muted); font-size: var(--text-sm); line-height: 1.4; }
          .warn { margin: 0; color: var(--accent-2); font-size: var(--text-base); }
          .row { display: flex; align-items: center; gap: 0.5rem; }
          .toggle {
            min-height: var(--control-h);
            display: flex;
            gap: 0.5rem;
            align-items: center;
            font-size: var(--text-base);
            line-height: 1.25;
            font-weight: 600;
            padding: 0.7rem 0.85rem;
            border: 1px solid var(--border);
            border-radius: var(--radius-xs);
            background: var(--box);
            box-shadow: var(--shadow-soft);
          }
          .row input {
            flex: 1;
            min-width: 0;
            height: var(--control-h);
            min-height: var(--control-h);
            border: 1px solid var(--border);
            background: var(--box);
            border-radius: var(--radius-xs);
            padding: 0.75rem 0.9rem;
            font: inherit;
            font-size: var(--text-base);
            line-height: 1.25;
            outline: none;
            box-shadow: var(--shadow-soft);
          }
          .row .btn {
            height: var(--control-h);
            min-height: var(--control-h);
          }
          .row input:focus-visible {
            border-color: rgba(15,118,110,0.55);
            box-shadow: var(--focus-ring);
          }
          .share-pane textarea {
            border: 1px solid var(--border);
            background: var(--box);
            border-radius: var(--radius-xs);
            padding: 0.75rem 0.9rem;
            outline: none;
            box-shadow: var(--shadow-soft);
            width: 100%;
            resize: vertical;
          }
          .share-pane textarea:focus-visible {
            border-color: rgba(15,118,110,0.55);
            box-shadow: var(--focus-ring);
          }
          .breakout-list {
            list-style: none; margin: 0; padding: 0; display: grid; gap: 0.4rem;
          }
          .breakout-list li {
            display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
            padding: 0.55rem 0.65rem; border: 1px solid var(--border); border-radius: 12px;
            background: var(--box);
          }
          .breakout-list span { font-weight: 600; font-size: var(--text-base); line-height: 1.25; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
          .share-export {
            display: grid;
            gap: 0.7rem;
            padding-top: 1rem;
            border-top: 1px solid rgba(28,25,23,0.08);
          }
          .share-export-heading { display: grid; gap: 0.2rem; }
          .share-export-heading h3 { margin: 0; font-size: var(--text-lg); line-height: 1.25; letter-spacing: -0.01em; }
          .share-export-heading p { margin: 0; color: var(--muted); font-size: var(--text-sm); line-height: 1.4; }
          .share-export-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
          .share-export-actions .btn { min-height: var(--control-h); }
          .share-submission-open { width: 100%; min-height: var(--control-h); }
          .share-ai {
            display: grid;
            gap: 0.7rem;
            padding-top: 1rem;
            border-top: 1px solid rgba(28,25,23,0.08);
          }
          .share-ai-heading { display: grid; gap: 0.2rem; }
          .share-ai-heading h3 { margin: 0; font-size: var(--text-lg); line-height: 1.25; letter-spacing: -0.01em; }
          .share-ai-heading p { margin: 0; color: var(--muted); font-size: var(--text-sm); line-height: 1.45; }
          .share-ai-copy { min-height: var(--control-h); }
          .share-ai-anon {
            display: flex;
            align-items: flex-start;
            gap: 0.55rem;
            cursor: pointer;
          }
          .share-ai-anon input { margin-top: 0.2rem; width: 1.05rem; height: 1.05rem; flex: 0 0 auto; }
          .share-ai-anon span { display: grid; gap: 0.15rem; }
          .share-ai-anon strong { font-size: var(--text-base); line-height: 1.25; }
          .share-ai-providers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.4rem; }
          .share-ai-providers .btn {
            min-height: var(--control-h);
            padding: 0.4rem 0.3rem;
            font-size: var(--text-sm);
            line-height: 1.2;
            text-align: center;
            text-decoration: none;
          }
          @media (max-width: 560px) {
            .share-ai-providers { grid-template-columns: 1fr; }
          }
          @keyframes share-sheet-up {
            from { transform: translateY(100%); }
            to { transform: translateY(0); }
          }
          @media (max-width: 600px) {
            .share-backdrop { place-items: end center; padding: 0; }
            .share-modal {
              width: 100%;
              max-height: min(92vh, 92dvh);
              padding: 1.1rem 1rem calc(1rem + env(safe-area-inset-bottom, 0px));
              border-radius: 20px 20px 0 0;
              border-bottom: 0;
              overflow-y: auto;
              overscroll-behavior: contain;
              animation: share-sheet-up 0.22s ease-out;
            }
            .share-export-actions .btn { flex: 1 1 auto; }
          }
          @media (prefers-reduced-motion: reduce) {
            .share-modal { animation: none; }
          }
        `}</style>
      </div>
    </div>
    {showingQr ? (
      <ShareQrDialog key={activeUrl} title={board.title} label={active.label} url={activeUrl} onClose={closeQr} />
    ) : null}
    </>
  );
}
