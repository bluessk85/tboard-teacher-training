import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import type {
  CustomFieldDef,
  CustomFieldType,
  PollView,
  Post,
  ReactionStyle,
  ReactionsMode,
  Section,
} from "@shared/types";
import { POLL_ATTACHMENT_TYPE, POST_COLORS } from "@shared/types";
import {
  REACTION_HEART_EMOJI,
  REACTION_THUMB_EMOJI,
} from "@shared/boardAccess";
import {
  isCommentsEnabled,
  parseReactionStyle,
  reactionEmojis,
  showCommentThreadToggle,
} from "@shared/engagement";
import {
  formatFieldDisplay,
  formatStars,
  moodById,
  sortCustomFieldDefs,
} from "@shared/customFields";
import {
  AUTHOR_NAME_MAX,
  formatPostTime,
  normalizeAuthorName,
  postPermalink,
} from "@shared/utils";
import { useConfirm } from "../lib/confirm";
import { writeClipboard } from "../lib/clipboard";
import { canManagePost } from "../lib/postPerms";
import { classifyBody } from "@shared/urlMedia";
import { AttachmentGallery } from "./AttachmentGallery";
import { Icon } from "./Icon";
import { OverflowMenu, type OverflowMenuItem } from "./OverflowMenu";
import { PollBlock } from "./PollBlock";
import { PostBody } from "./PostBody";
import { MentionText } from "./MentionText";

const EMOJIS = ["❤️", "👍", "🔥", "😂", "🎉", "⭐"];
const POST_COLOR_LABELS = ["흰색", "살구", "민트", "연두", "라일락", "주황", "하늘", "분홍"];

/** Collapse long bodies by default to keep card layout tidy. */
const BODY_COLLAPSE_CHARS = 280;
const BODY_COLLAPSE_LINES = 5;

function bodyNeedsCollapse(body: string): boolean {
  if (body.length > BODY_COLLAPSE_CHARS) return true;
  return body.split("\n").length > BODY_COLLAPSE_LINES;
}

function AttributionTime({ iso }: { readonly iso: string }) {
  const label = formatPostTime(iso);
  if (!label) return null;
  return (
    <time
      className="timestamp"
      dateTime={iso}
      title={new Date(iso).toLocaleString("ko-KR")}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {label}
    </time>
  );
}

function emojisForMode(mode: ReactionsMode): readonly string[] {
  if (mode === "off") return [];
  if (mode === "heart") return [REACTION_HEART_EMOJI];
  if (mode === "thumb") return [REACTION_THUMB_EMOJI];
  return EMOJIS;
}

type Props = {
  post: Post;
  canWrite: boolean;
  /** Comment form only — commenter role may have this without canWrite */
  canComment: boolean;
  isOwner: boolean;
  attribution?: boolean;
  /** Show post createdAt. Default false. */
  showTimestamps?: boolean;
  /** Board-level reaction set (classroom). When set, takes precedence over reactionsMode. */
  reactionStyle?: ReactionStyle;
  /** Reaction picker mode from board.settings. Default "all". */
  reactionsMode?: ReactionsMode;
  /**
   * When false, hide comment form (feature off). Existing comments stay.
   * Default true. Prefer explicit prop from BoardPage over reading settings.
   */
  commentsEnabled?: boolean;
  /** Board custom field defs for label display. */
  customFields?: CustomFieldDef[];
  compact?: boolean;
  /** Skip body clamp. Used in the full-screen post view. */
  expanded?: boolean;
  /** Card click opens this instead of inline edit. */
  onOpen?: () => void;
  /** Board is frozen. Guests get read-only reactions and cannot vote. */
  frozen?: boolean;
  onEdit: () => void;
  /** Owner/author one-click paper color. */
  onColorChange?: (color: string) => void;
  onAuthorChange?: (authorName: string) => void | Promise<void>;
  onDelete: () => void;
  onDuplicate?: () => void;
  onApprove: () => void;
  onReact: (emoji: string) => void;
  onComment: (body: string) => void;
  /** Owner-only comment delete (server is owner-only; no author_key path). */
  onDeleteComment?: (commentId: string) => void | Promise<void>;
  onPollUpdated?: (poll: PollView) => void;
  onCopyLink?: () => void | Promise<void>;
  onTogglePin?: () => void;
  onMoveSection?: (sectionId: string | null) => void;
  onAuthorClick?: (authorName: string) => void;
  onToggleHidden?: () => void;
  /** Owner: pin this post on every viewer's screen. */
  onSpotlight?: () => void;
  spotlightOn?: boolean;
  copyTargets?: { slug: string; title: string }[];
  onCopyToBoard?: (slug: string) => void;
  sections?: Section[];
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
  style?: React.CSSProperties;
  className?: string;
  /** Board slug; when set and onCopyLink missing, overflow includes 링크 복사. */
  permalink?: string;
};

export function PostCard({
  post,
  canWrite,
  canComment,
  isOwner,
  attribution = true,
  showTimestamps = false,
  reactionStyle,
  reactionsMode = "all",
  commentsEnabled = true,
  customFields,
  compact,
  expanded = false,
  frozen = false,
  onOpen,
  onEdit,
  onColorChange,
  onAuthorChange,
  onDelete,
  onDuplicate,
  onApprove,
  onReact,
  onComment,
  onDeleteComment,
  onPollUpdated,
  onCopyLink,
  onTogglePin,
  onMoveSection,
  onAuthorClick,
  onToggleHidden,
  onSpotlight,
  spotlightOn = false,
  copyTargets,
  onCopyToBoard,
  sections,
  dragHandleProps,
  style,
  className,
  permalink,
}: Props) {
  const confirm = useConfirm();
  const uid = useId();
  const titleId = `${uid}-title`;
  const bodyId = `${uid}-body`;
  const commentsId = `${uid}-comments`;
  const [comment, setComment] = useState("");
  const [showComments, setShowComments] = useState(false);
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const [copyNote, setCopyNote] = useState("");
  const copyTimerRef = useRef<number | null>(null);
  const [editingAuthor, setEditingAuthor] = useState(false);
  const [authorDraft, setAuthorDraft] = useState(post.authorName);
  const authorInputRef = useRef<HTMLInputElement>(null);
  const authorBtnRef = useRef<HTMLButtonElement>(null);
  const authorBusyRef = useRef(false);
  const editingAuthorRef = useRef(false);
  const focusAuthorBtnRef = useRef(false);
  // Manage (edit/delete/move) still requires canWrite, not canComment.
  const canManage = canManagePost(post, { isOwner, canWrite });
  const reactionsLocked = frozen && !isOwner;
  const canEditAuthor = Boolean(canManage && onAuthorChange);
  const classified = useMemo(
    () => classifyBody(post.body || "", post.attachments),
    [post.body, post.attachments],
  );
  const longBody = !expanded && bodyNeedsCollapse(classified.text);
  const showBody = Boolean(
    classified.text || classified.imageUrls.length || classified.linkUrls.length,
  );
  const bodyCollapsed = longBody && !bodyExpanded;
  const canDeleteComments = Boolean(isOwner && onDeleteComment);
  const commentsOn = isCommentsEnabled({ commentsEnabled });
  const commentCount = (post.comments || []).length;
  const showThreadToggle = showCommentThreadToggle({
    commentsEnabled: commentsOn,
    commentCount,
  });
  const showCommentForm = Boolean(canComment) && commentsOn;
  const reactEmojis =
    reactionStyle !== undefined
      ? reactionEmojis(parseReactionStyle(reactionStyle))
      : emojisForMode(reactionsMode);
  const reactionsOff =
    reactionStyle !== undefined
      ? parseReactionStyle(reactionStyle) === "off"
      : reactionsMode === "off";
  const visibleReactions = (post.reactions || []).filter(
    (r) => r.count > 0 && (reactionsOff || reactEmojis.includes(r.emoji)),
  );
  const canReact = !reactionsLocked && reactEmojis.length > 0;
  const showReacts = visibleReactions.length > 0 || canReact || showThreadToggle;
  const paper = !post.color || post.color === "#fff8e7" ? "#ffffff" : post.color;
  const fieldRows = useMemo(() => {
    const defs = sortCustomFieldDefs(customFields);
    if (!defs.length) return [];
    const rows: {
      id: string;
      label: string;
      display: string;
      type: CustomFieldType;
      value: string | number | null;
    }[] = [];
    for (const def of defs) {
      const raw = post.fields?.[def.id];
      const display = formatFieldDisplay(def, raw);
      if (display == null) continue;
      rows.push({
        id: def.id,
        label: def.label,
        display,
        type: def.type,
        value: raw ?? null,
      });
    }
    return rows;
  }, [customFields, post.fields]);

  function announceCopy(message: string) {
    setCopyNote(message);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyNote("");
      copyTimerRef.current = null;
    }, 1800);
  }

  async function copyPostLink() {
    try {
      if (permalink) {
        await writeClipboard(postPermalink(location.origin, permalink, post.id));
      } else if (onCopyLink) {
        await onCopyLink();
      } else {
        return;
      }
      announceCopy("링크 복사됨");
    } catch {
      announceCopy("링크 복사 실패");
    }
  }

  async function handleDeleteComment(commentId: string) {
    if (!onDeleteComment) return;
    const ok = await confirm({
      title: "댓글 삭제",
      message: "이 댓글을 삭제할까요?",
      confirmLabel: "삭제",
      danger: true,
    });
    if (!ok) return;
    await onDeleteComment(commentId);
  }

  const pinned = post.position?.pinned === true;
  const hidden = post.position?.hidden === true;
  const menuItems = useMemo(() => {
    const items: OverflowMenuItem[] = [];
    if (canManage) {
      items.push({ label: "수정", onClick: onEdit });
    }
    if (onCopyLink || permalink) {
      items.push({ label: "링크 복사", onClick: () => void copyPostLink() });
    }
    if (isOwner && post.status === "pending") {
      items.push({ label: "승인", onClick: onApprove });
    }
    if (canManage && onDuplicate) {
      items.push({ label: "복제", onClick: onDuplicate });
    }
    if (canManage && onTogglePin) {
      items.push({ label: pinned ? "고정 해제" : "고정", onClick: onTogglePin });
    }
    if (canManage && onToggleHidden) {
      items.push({ label: hidden ? "숨김 해제" : "숨기기", onClick: onToggleHidden });
    }
    if (isOwner && onSpotlight) {
      items.push({
        label: spotlightOn ? "스포트라이트 해제" : "스포트라이트",
        onClick: onSpotlight,
      });
    }
    if (canManage && onMoveSection && sections?.length) {
      const sectionItems = [
        ...(post.sectionId
          ? [{ label: "섹션 없음", onClick: () => onMoveSection(null) }]
          : []),
        ...sections
          .filter((s) => s.id !== post.sectionId)
          .map((s) => ({
            label: s.title,
            onClick: () => onMoveSection(s.id),
          })),
      ];
      if (sectionItems.length > 0) {
        items.push({
          label: "섹션 이동",
          submenu: {
            title: "섹션 이동",
            items: sectionItems,
          },
        });
      }
    }
    if (onCopyToBoard && copyTargets?.length) {
      items.push({
        label: "다른 보드로 복사",
        submenu: {
          title: "다른 보드로 복사",
          searchable: copyTargets.length >= 6,
          emptyText: "일치하는 보드가 없습니다.",
          items: copyTargets.map((b) => ({
            label: b.title,
            onClick: () => onCopyToBoard(b.slug),
          })),
        },
      });
    }
    if (canManage) {
      items.push({ label: "삭제", onClick: onDelete, danger: true, dividerBefore: true });
    }
    return items;
  }, [
    canManage,
    isOwner,
    onApprove,
    onCopyLink,
    onDelete,
    onDuplicate,
    onEdit,
    onMoveSection,
    onTogglePin,
    pinned,
    hidden,
    onToggleHidden,
    onSpotlight,
    spotlightOn,
    onCopyToBoard,
    copyTargets,
    permalink,
    post.id,
    post.sectionId,
    post.status,
    sections,
  ]);

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    const body = comment.trim();
    if (!body) return;
    await onComment(body);
    setComment("");
    setShowComments(true);
  }

  editingAuthorRef.current = editingAuthor;

  useEffect(() => {
    if (editingAuthorRef.current) return;
    setAuthorDraft(post.authorName);
  }, [post.authorName]);

  useEffect(() => {
    if (editingAuthor) {
      const el = authorInputRef.current;
      if (!el) return;
      el.focus();
      el.select();
      return;
    }
    if (!focusAuthorBtnRef.current) return;
    focusAuthorBtnRef.current = false;
    authorBtnRef.current?.focus();
  }, [editingAuthor]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  function startAuthorEdit(e: MouseEvent<HTMLButtonElement>) {
    e.stopPropagation();
    if (!canEditAuthor) return;
    authorBusyRef.current = false;
    setAuthorDraft(post.authorName);
    setEditingAuthor(true);
  }

  async function commitAuthor() {
    if (authorBusyRef.current) return;
    authorBusyRef.current = true;
    focusAuthorBtnRef.current = true;
    setEditingAuthor(false);
    try {
      if (!onAuthorChange) return;
      const next = normalizeAuthorName(authorDraft);
      setAuthorDraft(next);
      if (next === post.authorName) return;
      await onAuthorChange(next);
    } catch (err) {
      setAuthorDraft(post.authorName);
      if (err instanceof Error) return;
      throw err;
    } finally {
      queueMicrotask(() => {
        authorBusyRef.current = false;
      });
    }
  }

  function onAuthorKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.key === "Process") return;
    if (e.key === "Enter") {
      e.preventDefault();
      void commitAuthor();
    } else if (e.key === "Escape") {
      e.preventDefault();
      authorBusyRef.current = true;
      focusAuthorBtnRef.current = true;
      setAuthorDraft(post.authorName);
      setEditingAuthor(false);
      queueMicrotask(() => {
        authorBusyRef.current = false;
      });
    }
  }

  function onCardClick(e: MouseEvent<HTMLElement>) {
    if (!onOpen) return;
    const target = e.target as HTMLElement;
    const hit = target.closest(
      "button, input, textarea, select, .reacts, .comments, .poll-block, .menu, .post-top, .post-color-picker",
    );
    if (hit && e.currentTarget.contains(hit)) return;
    if (window.getSelection()?.toString()) return;
    const link = target.closest("a");
    if (link && e.currentTarget.contains(link)) return;
    onOpen();
  }

  const hasAttachments = Boolean(
    post.attachments?.some((a) => a.type !== POLL_ATTACHMENT_TYPE),
  );

  return (
    <article
      id={post.id}
      data-post-id={post.id}
      aria-labelledby={post.title ? titleId : undefined}
      className={`post-card ${compact ? "compact" : ""} ${pinned ? "is-pinned" : ""} ${hidden ? "is-hidden" : ""} ${showComments ? "is-thread-open" : ""} ${editingAuthor ? "is-editing-author" : ""} ${canManage ? "is-editable" : ""} ${className || ""}`}
      style={{
        background: paper,
        ["--post-paper" as string]: paper,
        ...style,
      }}
      onClick={onCardClick}
    >
      <div className="post-inner">
      {post.title ? <h3 className={menuItems.length ? "with-post-menu" : undefined} id={titleId}>{post.title}</h3> : null}
      <div
        className={`post-top ${dragHandleProps ? "drag" : ""}`}
        {...dragHandleProps}
        style={dragHandleProps ? { cursor: "grab", ...dragHandleProps.style } : undefined}
      >
        {pinned ? <span className="badge pin">고정</span> : null}
        {hidden ? <span className="badge">숨김</span> : null}
        {post.status === "pending" ? <span className="badge">대기중</span> : null}
        {post.status === "draft" ? (
          <span className="badge">
            {post.position?.scheduledAt ? "예약" : "초안"}
          </span>
        ) : null}
        {attribution ? (
          <div className="post-meta">
            {editingAuthor && canEditAuthor ? (
              <input
                ref={authorInputRef}
                className="author-input"
                value={authorDraft}
                maxLength={AUTHOR_NAME_MAX}
                aria-label="작성자"
                autoComplete="nickname"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setAuthorDraft(e.target.value)}
                onBlur={() => void commitAuthor()}
                onKeyDown={onAuthorKeyDown}
              />
            ) : canEditAuthor ? (
              <button
                ref={authorBtnRef}
                type="button"
                className="author author-edit"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={startAuthorEdit}
                aria-label={`작성자 ${post.authorName} — 수정`}
                title="작성자 수정"
              >
                {authorDraft}
              </button>
            ) : onAuthorClick ? (
              <button
                type="button"
                className="author author-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onAuthorClick(post.authorName);
                }}
              >
                {post.authorName}
              </button>
            ) : post.authorName ? (
              <span className="author">{post.authorName}</span>
            ) : null}
            {showTimestamps ? <AttributionTime iso={post.createdAt} /> : null}
          </div>
        ) : showTimestamps && post.createdAt ? (
          <AttributionTime iso={post.createdAt} />
        ) : null}
        {menuItems.length || (canManage && onColorChange) ? (
          <div className="menu">
            <OverflowMenu
              items={menuItems}
              label="포스트 메뉴"
              header={
                canManage && onColorChange ? (
                  <div
                    className="post-color-picker"
                    role="group"
                    aria-label="카드 색상"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {POST_COLORS.map((swatch, index) => {
                      const selected = paper.toLowerCase() === swatch.toLowerCase();
                      const label = POST_COLOR_LABELS[index] ?? swatch;
                      return (
                        <button
                          key={swatch}
                          type="button"
                          className={`post-color-swatch${selected ? " on" : ""}`}
                          style={{ background: swatch }}
                          aria-label={`카드 색상 ${label}`}
                          aria-pressed={selected}
                          title={label}
                          onClick={() => {
                            if (!selected) onColorChange(swatch);
                          }}
                        />
                      );
                    })}
                  </div>
                ) : undefined
              }
            />
          </div>
        ) : null}
      </div>
      {showBody ? (
        <div className="body-wrap" id={bodyId}>
          {classified.text ? (
            <p className={`body ${bodyCollapsed ? "clamped" : ""}`}>
              <MentionText text={classified.text} />
            </p>
          ) : null}
          <PostBody
            classified={{ ...classified, text: "" }}
            collapsed={false}
          />
          {longBody ? (
            <button
              type="button"
              className="linkish body-toggle"
              aria-expanded={bodyExpanded}
              aria-controls={bodyId}
              onClick={() => setBodyExpanded((v) => !v)}
            >
              {bodyExpanded ? "접기" : "더 보기"}
            </button>
          ) : null}
        </div>
      ) : null}
      {fieldRows.length ? (
        <dl className="post-fields">
          {fieldRows.map((row) => (
            <div key={row.id} className={`post-field post-field-${row.type}`}>
              <dt>{row.label}</dt>
              <dd>
                {row.type === "mood" && typeof row.value === "string" ? (
                  <span className="cf-mood-read">
                    <span aria-hidden="true">{moodById(row.value)?.emoji ?? ""}</span>
                    {moodById(row.value)?.label ?? row.display}
                  </span>
                ) : row.type === "stars" && typeof row.value === "number" ? (
                  <span className="cf-star-read" title={row.display}>
                    {formatStars(row.value)}
                  </span>
                ) : (
                  row.display
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {post.poll && onPollUpdated ? (
        <PollBlock
          postId={post.id}
          poll={post.poll}
          compact={compact}
          readOnly={reactionsLocked}
          onUpdated={onPollUpdated}
        />
      ) : null}
      {hasAttachments ? (
        <AttachmentGallery attachments={post.attachments} compact={compact} />
      ) : null}
      {showReacts ? (
        <div className="reacts">
          {visibleReactions.map((r) => {
            const content = <><span className="emoji">{r.emoji}</span><span className="count">{r.count}</span></>;
            const label = `${r.emoji} 반응 ${r.count}개`;
            return canReact ? (
              <button key={r.emoji} type="button" className={`react${r.reacted ? " on" : ""}`}
                aria-label={label} aria-pressed={r.reacted === true} onClick={() => onReact(r.emoji)}>
                {content}
              </button>
            ) : (
              <span key={r.emoji} className="react read-only" role="img" aria-label={label}>{content}</span>
            );
          })}
          {canReact ? (
            <OverflowMenu
              icon="emojiPlus"
              label="반응 추가"
              restoreFocusOnSelect
              items={reactEmojis.map((emoji) => ({
                label: `${emoji} ${({
                  "❤️": "하트", "👍": "좋아요", "🔥": "멋져요",
                  "😂": "웃겨요", "🎉": "축하해요", "⭐": "별",
                } as Record<string, string>)[emoji] || "반응"}`,
                onClick: () => onReact(emoji),
              }))}
            />
          ) : null}
          {showThreadToggle ? (
            <button
              type="button"
              className="linkish comments-toggle"
              aria-label={`댓글 ${commentCount}`}
              aria-expanded={showComments}
              aria-controls={showComments ? commentsId : undefined}
              onClick={() => setShowComments((v) => !v)}
            >
              <Icon name="comment" size={16} /><span>{commentCount}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {showComments && showThreadToggle ? (
        <div className="comments" id={commentsId}>
          {(post.comments || []).map((c) => (
            <div key={c.id} className="comment">
              <div className="comment-head">
                {attribution ? <strong>{c.authorName}</strong> : null}
                {attribution && showTimestamps ? <AttributionTime iso={c.createdAt} /> : null}
                {canDeleteComments ? (
                  <button
                    type="button"
                    className="linkish danger comment-delete"
                    aria-label="댓글 삭제"
                    onClick={() => handleDeleteComment(c.id)}
                  >
                    삭제
                  </button>
                ) : null}
              </div>
              <span>
                <MentionText text={c.body} />
              </span>
            </div>
          ))}
          {showCommentForm ? (
            <form onSubmit={submitComment} className="comment-form">
              <input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="댓글 작성"
                aria-label="댓글 작성"
              />
              <button className="btn" type="submit" disabled={!comment.trim()}>
                등록
              </button>
            </form>
          ) : null}
        </div>
      ) : null}
      {copyNote ? (
        <div className="post-copy-toast" role="status" aria-live="polite">
          {copyNote}
        </div>
      ) : null}
      </div>
      <style>{`
        .post-card {
          border-radius: 12px;
          padding: 0;
          overflow: hidden;
          box-shadow: 0 2px 8px rgba(28,25,23,0.08);
          border: 1px solid rgba(28,25,23,0.07);
          animation: rise 0.3s ease both;
          letter-spacing: -0.01em;
          min-width: 0;
          width: 100%;
          box-sizing: border-box;
        }
        .post-inner { position: relative; padding: 0.75rem 0.85rem 0.65rem; }
        .post-card .att-gallery { margin-top: 0; }
        .post-card .att-gallery.hero {
          border-radius: 0;
          gap: 0;
        }
        .post-card .att-gallery.hero .att-thumb { border-radius: 0; }
        .post-card .att-gallery.hero .og-card { border: 0; border-radius: 0; }
        .post-card.compact .post-inner { padding: 0.75rem 0.8rem 0.65rem; }
        .post-card.is-pinned { box-shadow: 0 0 0 2px rgba(15,118,110,0.28), 0 10px 28px rgba(28,25,23,0.08); }
        .post-card.post-flash { outline: 3px solid var(--accent); outline-offset: 2px; }
        .post-top {
          display: flex;
          gap: 0.5rem;
          align-items: center;
          margin-bottom: 0.35rem;
          min-height: 1.25rem;
          flex-wrap: wrap;
        }
        .post-top:empty:not(.drag) { display: none; }
        .post-color-picker {
          display: grid;
          grid-template-columns: repeat(8, 1fr);
          gap: 0.28rem;
          align-items: center;
          justify-items: center;
        }
        .post-color-swatch {
          width: 1.25rem;
          height: 1.25rem;
          min-width: 1.25rem;
          padding: 0;
          border-radius: 999px;
          border: 1px solid rgba(28, 25, 23, 0.18);
          cursor: pointer;
          transition: transform 0.12s ease, box-shadow 0.12s ease;
        }
        .post-color-swatch:hover { transform: scale(1.1); }
        .post-color-swatch.on {
          box-shadow: 0 0 0 2px #fff, 0 0 0 3.5px var(--accent);
        }
        .post-color-swatch:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
        .post-card h3.with-post-menu { padding-inline-end: 1.85rem; }
        .post-card h3 + .post-top:has(> .menu:only-child):not(.drag) { min-height: 0; margin-bottom: 0; }
        .post-card h3 + .post-top .menu { position: absolute; inset: 0.4rem 0.35rem auto auto; }
        .post-top .menu .icon-more { transform: rotate(90deg); }
        .post-top.drag:active { cursor: grabbing; }
        .post-meta {
          display: flex;
          gap: 0.4rem;
          align-items: center;
          min-width: 0;
        }
        .author, .author-edit, .author-btn {
          font-size: 0.75rem;
          font-weight: 700;
          color: var(--muted);
          overflow-wrap: anywhere;
          letter-spacing: 0.01em;
          line-height: 1.3;
        }
        .author-edit, .author-btn {
          border: 0; background: transparent; padding: 0; cursor: pointer;
          font-family: inherit; text-align: start;
        }
        .author-edit:hover, .author-btn:hover { color: var(--accent); text-decoration: underline; }
        .author-input {
          font-size: 0.75rem;
          font-weight: 700;
          border: 1px solid var(--border);
          border-radius: 8px;
          padding: 0.15rem 0.4rem;
          max-width: 9rem;
        }
        .timestamp {
          font-size: 0.7rem;
          font-weight: 600;
          color: rgba(28,25,23,0.45);
          letter-spacing: 0.01em;
          line-height: 1.3;
          white-space: nowrap;
        }
        .badge {
          font-size: 0.68rem;
          font-weight: 700;
          background: #f59e0b;
          color: white;
          border-radius: 999px;
          padding: 0.15rem 0.5rem;
          line-height: 1.2;
        }
        .badge.pin { background: var(--accent); }
        .menu {
          margin-left: auto;
          display: flex;
          flex-shrink: 0;
        }
        .linkish {
          background: none;
          border: none;
          cursor: pointer;
          font-size: 0.74rem;
          color: rgba(28,25,23,0.5);
          font-weight: 650;
          padding: 0.2rem 0.4rem;
          border-radius: 8px;
          line-height: 1.3;
          letter-spacing: 0.01em;
        }
        .linkish:hover { background: rgba(28,25,23,0.05); color: var(--ink); }
        .linkish.danger { color: var(--accent-2); }
        .post-card h3 {
          margin: 0 0 0.5rem;
          font-size: 1.08rem;
          font-family: var(--display);
          line-height: 1.35;
          letter-spacing: -0.02em;
          font-weight: 700;
          overflow-wrap: anywhere;
          text-wrap: pretty;
        }
        .body-wrap { margin: 0 0 0.35rem; }
        .body {
          margin: 0;
          white-space: pre-wrap;
          line-height: 1.55;
          font-size: 0.92rem;
          letter-spacing: -0.01em;
          overflow-wrap: anywhere;
        }
        .body.clamped {
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 5;
          overflow: hidden;
          white-space: normal;
        }
        .body-toggle {
          margin-top: 0.25rem;
          padding-left: 0;
          color: var(--accent);
          font-weight: 700;
        }
        .body-toggle:hover { background: transparent; text-decoration: underline; }
        .post-fields {
          margin: 0.35rem 0 0.15rem;
          padding: 0;
          display: grid;
          gap: 0.25rem;
        }
        .post-field {
          display: grid;
          grid-template-columns: minmax(0, auto) 1fr;
          gap: 0.35rem 0.55rem;
          font-size: 0.8rem;
          line-height: 1.4;
          min-width: 0;
        }
        .post-field dt {
          margin: 0;
          font-weight: 700;
          color: rgba(28,25,23,0.55);
          white-space: nowrap;
        }
        .post-field-mood dd,
        .post-field-stars dd,
        .post-field-yesno dd {
          font-weight: 700;
        }
        .post-field dt::after {
          content: ":";
        }
        .post-field dd {
          margin: 0;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          color: rgba(28,25,23,0.82);
        }
        .reacts {
          display: flex;
          flex-wrap: wrap;
          gap: 0.15rem;
          margin-top: 0.22rem;
          align-items: center;
        }
        .react {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.2rem;
          border: 1px solid transparent;
          background: transparent;
          border-radius: 999px;
          padding: 0.2rem 0.45rem;
          cursor: pointer;
          line-height: 1;
          min-height: 1.7rem;
        }
        .react .emoji {
          font-size: 0.95rem;
          line-height: 1;
          display: block;
        }
        .react .count {
          font-size: 0.72rem;
          font-weight: 700;
          color: rgba(28,25,23,0.55);
          line-height: 1;
        }
        .react:hover {
          background: rgba(255,255,255,0.72);
          border-color: rgba(28,25,23,0.08);
        }
        .react.on {
          background: rgba(255,255,255,0.9);
          border-color: rgba(15,118,110,0.35);
        }
        .react.read-only {
          cursor: default;
          pointer-events: none;
        }
        .comments-toggle { margin-left: 0.1rem; gap: 0.25rem; text-decoration: none; }
        .comments { margin-top: 0.65rem; display: grid; gap: 0.4rem; }
        .comment {
          font-size: 0.84rem;
          line-height: 1.45;
          background: rgba(255,255,255,0.55);
          border-radius: 10px;
          padding: 0.45rem 0.6rem;
          display: grid;
          gap: 0.15rem;
        }
        .comment-head {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          min-width: 0;
        }
        .comment strong {
          font-size: 0.75rem;
          color: rgba(28,25,23,0.6);
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .comment-delete {
          margin-left: auto;
          flex-shrink: 0;
          padding: 0.1rem 0.3rem;
          font-size: 0.7rem;
        }
        .comment-form { display: flex; gap: 0.4rem; margin-top: 0.15rem; }
        .comment-form input {
          flex: 1;
          border: 1px solid var(--border);
          border-radius: 999px;
          padding: 0.5rem 0.8rem;
          background: var(--box);
          box-shadow: var(--shadow-soft);
        }
        .comment-form .btn { padding: 0.45rem 0.85rem; min-height: auto; }
        .post-card .overflow-trigger {
          width: 2rem;
          height: 2rem;
          font-size: 1rem;
        }
        .post-card .react {
          min-width: 2rem;
          min-height: 2rem;
          padding: 0.25rem 0.5rem;
        }
        .post-card .linkish {
          display: inline-flex;
          align-items: center;
          min-height: 2rem;
        }
        .post-card .comments-toggle { color: var(--muted); }
        .post-card .author-edit,
        .post-card .author-btn {
          min-height: 1.5rem;
          padding: 0.12rem 0.2rem;
          margin: -0.12rem -0.2rem;
          border-radius: 8px;
        }
        .post-card .react:focus-visible,
        .post-card .linkish:focus-visible,
        .post-card .author-edit:focus-visible,
        .post-card .author-btn:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
        .post-copy-toast {
          position: absolute;
          right: 0.7rem;
          bottom: 0.7rem;
          z-index: 5;
          padding: 0.4rem 0.65rem;
          border-radius: 999px;
          background: rgba(28, 25, 23, 0.9);
          color: #fff;
          font-size: 0.74rem;
          font-weight: 700;
          line-height: 1.2;
          pointer-events: none;
          animation: rise 0.18s ease both;
        }
        @media (hover: none), (max-width: 520px) {
          .post-card .overflow-trigger {
            width: 2.75rem;
            height: 2.75rem;
          }
          .post-card .react {
            min-width: 2.25rem;
            min-height: 2.25rem;
          }
          .post-card h3.with-post-menu { padding-inline-end: 2.45rem; }
          .post-card .reacts .overflow-trigger { width: 2.25rem; height: 2.25rem; }
          .post-card .linkish {
            min-height: 2.75rem;
          }
        }
        @media (max-width: 520px) {
          .comment-form input { font-size: 1rem; }
          .post-copy-toast { right: 0.55rem; bottom: 0.55rem; }
        }
      `}</style>
    </article>
  );
}
