import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { Attachment, BoardSnapshot, PollView, Post, ReactionSummary, RealtimeEvent } from "@shared/types";
import {
  BOARD_FORMATS,
  POLL_ATTACHMENT_TYPE,
  POST_COLORS,
  isWallpaperImage,
  wallpaperStyleProps,
} from "@shared/types";
import { boardSearchStatus, layoutWithoutSearchOnlyArchive } from "@shared/boardSearch";
import {
  formatRequiresSections,
  getReactionsMode,
  sectionUnitLabel,
  isBlankAuthorName,
  isCommentsEnabled,
  isRequireDisplayName,
  isShowTimestamps,
} from "@shared/boardAccess";
import { pollShowResults } from "@shared/poll";
import { normalizeAuthorName, pickRandomSpotlightId, postIdFromHash } from "@shared/utils";
import { parseMediaEmbed } from "@shared/mediaEmbed";
import { contentPackById, contentPacksForFormat } from "@shared/contentPacks";
import { api } from "../lib/api";
import { useConfirm } from "../lib/confirm";
import { usePrompt } from "../lib/prompt";
import { getDisplayName, setDisplayName, useBoardSocket } from "../hooks/useBoardSocket";
import { useSandboxBoardActions } from "../hooks/useSandboxBoardActions";
import { downloadBoardCsv, downloadBoardJson } from "../lib/exportBoard";
import { BoardBar } from "../components/BoardBar";
import { BoardPrint } from "../components/BoardPrint";
import { PostCard } from "../components/PostCard";
import { BoardLayout } from "../components/layouts/BoardLayout";
import { ShareModal } from "../components/ShareModal";
import { SubmissionCheckModal } from "../components/SubmissionCheckModal";
import { AiClassroomModal } from "../components/AiClassroomModal";
import { BoardSettingsModal } from "../components/BoardSettingsModal";
import { ComposerModal } from "../components/ComposerModal";
import { InlineComposer } from "../components/InlineComposer";
import { PresentSlideshow } from "../components/PresentSlideshow";
import { canManagePost, isPostMine } from "../lib/postPerms";
import { CollapsedSectionsProvider } from "../lib/collapsedSections";
import { isPrintSupportedFormat } from "../lib/exportBoard";
import {
  filesFromPasteData,
  imageFilesFromPasteData,
  isTypingTarget,
} from "../lib/clipboardImages";
import {
  readRoster,
  rosterStorageKey,
  SUBMISSION_ROSTER_EVENT,
  summarizeRoster,
} from "../lib/submissionRoster";

type Gate =
  | { kind: "ok" }
  | { kind: "loading" }
  | { kind: "password"; title: string }
  | { kind: "private" }
  | { kind: "error"; message: string };

function focusFrameUrl(post: Post): string | null {
  for (const a of post.attachments || []) {
    const href = (a.preview?.url || a.url || "").trim();
    if (!/^https?:\/\//i.test(href)) continue;
    if (parseMediaEmbed(href)) continue;
    return href;
  }
  return null;
}

function guestCreatedVisible(snapshot: BoardSnapshot, post: Post): boolean {
  if (snapshot.isOwner) return true;
  if (snapshot.shareMode === "submit" && !isPostMine(post)) return false;
  if (snapshot.breakoutSectionId && post.sectionId !== snapshot.breakoutSectionId) return false;
  if (post.position?.hidden === true) return false;
  return post.status === "published";
}

function guestDropsLivePost(snapshot: BoardSnapshot, post: Post): boolean {
  if (snapshot.isOwner) return false;
  if (post.position?.hidden === true) return true;
  if (snapshot.breakoutSectionId && post.sectionId !== snapshot.breakoutSectionId) return true;
  if (snapshot.shareMode === "submit" && !isPostMine(post)) return true;
  if (post.status === "pending" && !isPostMine(post)) return true;
  if (post.status === "draft" && !isPostMine(post)) return true;
  return false;
}

function incomingHidesViewerPoll(local: PollView, incoming: PollView): boolean {
  if (local.showResults && !incoming.showResults) return true;
  if (local.correctOptionId && !incoming.correctOptionId) return true;
  const localCounts = local.options.some((option) => typeof option.count === "number");
  const incomingCounts = incoming.options.some((option) => typeof option.count === "number");
  if (localCounts && !incomingCounts) return true;
  if (local.hasVoted && !incoming.hasVoted) return true;
  return local.myOptionIds.length > 0 && incoming.myOptionIds.length === 0;
}

function mergeLivePoll(local?: PollView, incoming?: PollView): PollView | undefined {
  if (!incoming) return local;
  if (!local || !incomingHidesViewerPoll(local, incoming)) return incoming;
  if (incoming.closed !== true) return local;
  return { ...local, closed: true, canVote: false };
}

function mergeLiveReactions(
  local: ReactionSummary[] | undefined,
  incoming: ReactionSummary[] | undefined,
): ReactionSummary[] | undefined {
  if (!incoming) return local;
  if (!local?.length || incoming.length === 0) return incoming;
  const reactedByEmoji = new Map(local.map((row) => [row.emoji, row.reacted]));
  return incoming.map((row) => ({
    emoji: row.emoji,
    count: row.count,
    reacted: reactedByEmoji.get(row.emoji) === true,
  }));
}

function mergeLivePost(local: Post, incoming: Post): Post {
  return {
    ...local,
    ...incoming,
    poll: mergeLivePoll(local.poll, incoming.poll),
    reactions: mergeLiveReactions(local.reactions, incoming.reactions),
  };
}

function toggleReactionLocally(
  reactions: ReactionSummary[] | undefined,
  emoji: string,
): ReactionSummary[] {
  const list = reactions ?? [];
  const current = list.find((row) => row.emoji === emoji);
  if (!current) return [...list, { emoji, count: 1, reacted: true }];
  const reacted = current.reacted !== true;
  const count = Math.max(0, current.count + (reacted ? 1 : -1));
  if (count === 0) return list.filter((row) => row.emoji !== emoji);
  return list.map((row) => (row.emoji === emoji ? { ...row, count, reacted } : row));
}

function leadingOptionIds(
  options: readonly { id: string }[],
  tallies: Record<string, number>,
): string[] {
  let max = 0;
  for (const opt of options) {
    const n = tallies[opt.id] ?? 0;
    if (n > max) max = n;
  }
  if (max === 0) return [];
  return options.filter((opt) => (tallies[opt.id] ?? 0) === max).map((opt) => opt.id);
}

export function BoardPage({ embed = false }: { embed?: boolean }) {
  const { slug = "" } = useParams();
  const [searchParams] = useSearchParams();
  const confirm = useConfirm();
  const askText = usePrompt();
  const shareParam = useMemo(() => {
    if (embed) return "view" as const;
    const s = searchParams.get("share");
    return s === "view" || s === "edit" || s === "submit" ? s : null;
  }, [searchParams, embed]);
  const sectionParam = useMemo(() => searchParams.get("section"), [searchParams]);
  const [snapshot, setSnapshot] = useState<BoardSnapshot | null>(null);
  const [gate, setGate] = useState<Gate>({ kind: "loading" });
  const [password, setPassword] = useState("");
  const [search, setSearch] = useState("");
  const [authorFilter, setAuthorFilter] = useState("");
  const [colorFilter, setColorFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "published" | "pending">("");
  const [submitAck, setSubmitAck] = useState(false);
  const [localSort, setLocalSort] = useState<"newest" | "oldest" | "score" | "manual" | null>(
    null,
  );
  const [copyTargets, setCopyTargets] = useState<{ slug: string; title: string }[]>([]);
  const [showShare, setShowShare] = useState(false);
  const [showSubmission, setShowSubmission] = useState(false);
  const [showAiClassroom, setShowAiClassroom] = useState(false);
  const [printBoardId, setPrintBoardId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  /** Client-only soft present mode (2.3): no server flag; Esc exits. */
  const [presentMode, setPresentMode] = useState(false);
  /** Live WS notice (client-only; no email). */
  const [liveNotice, setLiveNotice] = useState<{
    postId: string;
    text: string;
  } | null>(null);
  const [liveUnread, setLiveUnread] = useState(0);
  const [composer, setComposer] = useState<{
    open: boolean;
    sectionId?: string | null;
    position?: Record<string, number | string>;
    edit?: Post | null;
    draftTitle?: string;
    draftBody?: string;
    draftAttachments?: Post["attachments"];
    seedFiles?: File[];
  }>({ open: false });
  const [inlineComposeKey, setInlineComposeKey] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [focusPostId, setFocusPostId] = useState<string | null>(null);
  const [lastComposeKey, setLastComposeKey] = useState<string | null>(() => {
    if (typeof sessionStorage === "undefined") return null;
    try {
      return sessionStorage.getItem(`tboard_compose_section:${slug}`) || null;
    } catch {
      return null;
    }
  });
  const [displayName, setName] = useState(getDisplayName());
  const [hashHighlightId, setHashHighlightId] = useState<string | null>(null);
  const [pageHash, setPageHash] = useState(
    () => (typeof window === "undefined" ? "" : window.location.hash),
  );
  const loadRef = useRef<() => Promise<void>>(async () => {});
  const reactionVersions = useRef(new Map<string, number>());
  const colorVersions = useRef(new Map<string, number>());
  const freezeEpoch = useRef(0);
  const freezeDesired = useRef<boolean | null>(null);
  const [rosterText, setRosterText] = useState("");

  // App-level skip link wraps the whole page; point it past the board header.
  // In presentation mode the ordinary board is hidden, so target the stage instead.
  const boardReady = gate.kind === "ok" && snapshot !== null;
  useEffect(() => {
    if (!boardReady) return;
    const skipLink = document.querySelector<HTMLAnchorElement>(".skip-link");
    if (!skipLink) return;
    const previousHref = skipLink.getAttribute("href");
    const previousLabel = skipLink.textContent;
    const targetId = presentMode ? "present-stage" : "board-main";
    const focusTarget = (event: Event) => {
      const target = document.getElementById(targetId);
      if (!target) return;
      event.preventDefault();
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    };
    skipLink.setAttribute("href", `#${targetId}`);
    skipLink.textContent = presentMode ? "발표로 건너뛰기" : "본문으로 건너뛰기";
    skipLink.addEventListener("click", focusTarget);
    return () => {
      skipLink.removeEventListener("click", focusTarget);
      if (previousHref) skipLink.setAttribute("href", previousHref);
      else skipLink.removeAttribute("href");
      skipLink.textContent = previousLabel;
    };
  }, [boardReady, presentMode]);

  // Live roster badge: same-tab custom event + cross-tab storage event.
  useEffect(() => {
    if (gate.kind !== "ok" || !snapshot) return;
    const boardId = snapshot.board.id;
    const refresh = () => setRosterText(readRoster(boardId));
    refresh();
    const onRoster = (event: Event) => {
      const detail = (event as CustomEvent<{ boardId?: string }>).detail;
      if (!detail?.boardId || detail.boardId === boardId) refresh();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === rosterStorageKey(boardId)) setRosterText(event.newValue ?? "");
    };
    window.addEventListener(SUBMISSION_ROSTER_EVENT, onRoster);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SUBMISSION_ROSTER_EVENT, onRoster);
      window.removeEventListener("storage", onStorage);
    };
  }, [gate.kind, snapshot?.board.id]);

  const sandboxBase = useSandboxBoardActions({
    slug,
    canWrite: snapshot?.canWrite ?? false,
    isOwner: snapshot?.isOwner ?? false,
    pageCount: snapshot?.pages?.length ?? 0,
  });

  const sandboxActions = useMemo(() => {
    return {
      ...sandboxBase,
      onCreatePage: sandboxBase.onCreatePage
        ? async () => {
            const page = await sandboxBase.onCreatePage!();
            if (page) {
              setSnapshot((prev) => {
                if (!prev) return prev;
                if (prev.pages?.some((p) => p.id === page.id)) return prev;
                return { ...prev, pages: [...(prev.pages || []), page] };
              });
            }
            return page;
          }
        : undefined,
      onDeletePage: sandboxBase.onDeletePage
        ? async (pageId: string) => {
            await sandboxBase.onDeletePage!(pageId);
            setSnapshot((prev) => {
              if (!prev) return prev;
              const pages = (prev.pages || []).filter((p) => p.id !== pageId);
              const fallback = [...pages].sort((a, b) => a.position - b.position)[0]?.id;
              return {
                ...prev,
                pages,
                canvasObjects: (prev.canvasObjects || []).filter((o) => o.pageId !== pageId),
                posts: prev.posts.map((p) =>
                  p.position.pageId === pageId && fallback
                    ? { ...p, position: { ...p.position, pageId: fallback } }
                    : p,
                ),
              };
            });
          }
        : undefined,
      onCreateCanvasObject: sandboxBase.onCreateCanvasObject
        ? async (
            input: Parameters<NonNullable<typeof sandboxBase.onCreateCanvasObject>>[0],
          ) => {
            const object = await sandboxBase.onCreateCanvasObject!(input);
            if (object) {
              setSnapshot((prev) => {
                if (!prev) return prev;
                if (prev.canvasObjects?.some((o) => o.id === object.id)) return prev;
                return {
                  ...prev,
                  canvasObjects: [...(prev.canvasObjects || []), object],
                };
              });
            }
            return object;
          }
        : undefined,
      onUpdateCanvasObject: sandboxBase.onUpdateCanvasObject
        ? async (
            id: string,
            patch: Parameters<NonNullable<typeof sandboxBase.onUpdateCanvasObject>>[1],
          ) => {
            await sandboxBase.onUpdateCanvasObject!(id, patch);
            setSnapshot((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                canvasObjects: (prev.canvasObjects || []).map((o) =>
                  o.id === id
                    ? {
                        ...o,
                        x: patch.x ?? o.x,
                        y: patch.y ?? o.y,
                        w: patch.w !== undefined ? patch.w : o.w,
                        h: patch.h !== undefined ? patch.h : o.h,
                        z: patch.z ?? o.z,
                        style: patch.style ? { ...o.style, ...patch.style } : o.style,
                        content: patch.content ? { ...o.content, ...patch.content } : o.content,
                      }
                    : o,
                ),
              };
            });
          }
        : undefined,
      onDeleteCanvasObject: sandboxBase.onDeleteCanvasObject
        ? async (id: string) => {
            await sandboxBase.onDeleteCanvasObject!(id);
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    canvasObjects: (prev.canvasObjects || []).filter((o) => o.id !== id),
                  }
                : prev,
            );
          }
        : undefined,
      onBatchCanvasObjects: sandboxBase.onBatchCanvasObjects
        ? async (
            pageId: string,
            objects: Parameters<NonNullable<typeof sandboxBase.onBatchCanvasObjects>>[1],
          ) => {
            const created = await sandboxBase.onBatchCanvasObjects!(pageId, objects);
            if (created?.length) {
              setSnapshot((prev) => {
                if (!prev) return prev;
                const have = new Set((prev.canvasObjects || []).map((o) => o.id));
                const add = created.filter((o) => !have.has(o.id));
                if (!add.length) return prev;
                return {
                  ...prev,
                  canvasObjects: [...(prev.canvasObjects || []), ...add],
                };
              });
            }
            return created;
          }
        : undefined,
    };
  }, [sandboxBase]);

  const applyEvent = useCallback((event: RealtimeEvent) => {
    if(event.type === "whiteboard.changed") { window.dispatchEvent(new CustomEvent("tboard-whiteboard-changed", {detail:event.revision})); return; }
    setSnapshot((prev) => {
      if (!prev) return prev;
      const blind = !prev.isOwner && prev.shareMode === "submit";
      const breakout = !prev.isOwner ? prev.breakoutSectionId : null;

      if (event.type === "post.created" && guestCreatedVisible(prev, event.post)) {
        const label = event.post.title?.trim() || "(제목 없음)";
        setLiveNotice({ postId: event.post.id, text: `새 글 · ${label}` });
        setLiveUnread((n) => n + 1);
      } else if (event.type === "comment.created" && !blind) {
        const host = prev.posts.find((p) => p.id === event.comment.postId);
        if (!breakout || host?.sectionId === breakout) {
          setLiveNotice({
            postId: event.comment.postId,
            text: `새 댓글 · ${event.comment.authorName || "익명"}`,
          });
          setLiveUnread((n) => n + 1);
        }
      }

      const next = {
        ...prev,
        posts: [...prev.posts],
        sections: [...prev.sections],
        connections: [...prev.connections],
        pages: [...(prev.pages || [])],
        canvasObjects: [...(prev.canvasObjects || [])],
      };
      switch (event.type) {
        case "post.created":
          if (!guestCreatedVisible(prev, event.post)) break;
          if (!next.posts.find((p) => p.id === event.post.id)) next.posts.unshift(event.post);
          break;
        case "post.updated":
        case "post.moved":
          if (guestDropsLivePost(prev, event.post)) {
            next.posts = next.posts.filter((p) => p.id !== event.post.id);
            break;
          }
          next.posts = next.posts.map((p) => (p.id === event.post.id ? mergeLivePost(p, event.post) : p));
          break;
        case "post.deleted":
          next.posts = next.posts.filter((p) => p.id !== event.postId);
          break;
        case "comment.created":
          next.posts = next.posts.map((p) =>
            p.id === event.comment.postId
              ? { ...p, comments: [...(p.comments || []), event.comment] }
              : p,
          );
          break;
        case "comment.deleted":
          next.posts = next.posts.map((p) =>
            p.id === event.postId
              ? { ...p, comments: (p.comments || []).filter((c) => c.id !== event.commentId) }
              : p,
          );
          break;
        case "reaction.updated":
          next.posts = next.posts.map((p) => {
            if (p.id !== event.postId) return p;
            const previous = new Map((p.reactions || []).map((r) => [r.emoji, r.reacted]));
            const incoming = event.reactions?.length
              ? event.reactions
              : [{ emoji: event.emoji, count: event.count }];
            const reactions: ReactionSummary[] = incoming.map((r) => ({
              emoji: r.emoji,
              count: r.count,
              reacted: previous.get(r.emoji) === true,
            }));
            return { ...p, reactions };
          });
          break;
        case "poll.updated":
          next.posts = next.posts.map((p) => {
            if (p.id !== event.postId || !p.poll) return p;
            const poll = p.poll;
            const closed = event.closed === true || poll.closed === true;
            const resultsVisible =
              typeof event.resultsVisible === "boolean"
                ? event.resultsVisible
                : poll.resultsVisible === true;
            const isAuthor = isPostMine(p);
            const resultVisibility = event.resultVisibility ?? poll.resultVisibility;
            const showResults = pollShowResults({
              closed,
              isOwner: prev.isOwner,
              isAuthor,
              resultVisibility,
              resultsVisible,
              hasVoted: poll.hasVoted,
            });
            const staff = prev.isOwner || isAuthor;
            const peeking =
              staff &&
              !closed &&
              !(resultVisibility === "after_vote" && poll.hasVoted) &&
              !(resultVisibility === "author_reveal" && resultsVisible);
            const nextPoll: PollView = {
              ...poll,
              resultVisibility,
              closed,
              canVote: closed ? false : poll.canVote,
              resultsVisible,
              showResults,
              peeking,
              canRevealResults:
                resultVisibility === "author_reveal" && !resultsVisible && !closed && staff,
              canClose: !closed && staff,
            };
            if (!showResults) {
              return {
                ...p,
                poll: {
                  ...nextPoll,
                  totalVoters: undefined,
                  leadingOptionIds: undefined,
                  correctOptionId: undefined,
                  votersByOption: undefined,
                  options: poll.options.map((o) => ({ id: o.id, label: o.label })),
                },
              };
            }
            const tallies = event.tallies;
            if (!tallies) return { ...p, poll: nextPoll };
            return {
              ...p,
              poll: {
                ...nextPoll,
                totalVoters: event.voterCount ?? poll.totalVoters,
                leadingOptionIds: leadingOptionIds(poll.options, tallies),
                options: poll.options.map((o) => ({
                  ...o,
                  count: tallies[o.id] ?? 0,
                })),
              },
            };
          });
          break;
        case "section.created":
          if (!next.sections.find((s) => s.id === event.section.id)) next.sections.push(event.section);
          break;
        case "section.updated":
          next.sections = next.sections.map((s) =>
            s.id === event.section.id ? event.section : s,
          );
          break;
        case "section.deleted":
          next.sections = next.sections.filter((s) => s.id !== event.sectionId);
          next.posts = next.posts.map((p) =>
            p.sectionId === event.sectionId ? { ...p, sectionId: null } : p,
          );
          break;
        case "board.updated": {
          const wasFrozen = next.frozen;
          next.board = event.board;
          const fr = event.board.settings?.frozen === true;
          next.frozen = fr;
          if (!next.isOwner && fr) {
            next.canWrite = false;
            next.canComment = false;
          } else if (!next.isOwner && wasFrozen && !fr) {
            // Share/role gates live on the server — refetch access flags.
            queueMicrotask(() => void loadRef.current());
          }
          break;
        }
        case "connection.created":
          if (!next.connections.find((c) => c.id === event.connection.id)) {
            next.connections.push(event.connection);
          }
          break;
        case "connection.deleted":
          next.connections = next.connections.filter((c) => c.id !== event.connectionId);
          break;
        case "board_page.created":
          if (!next.pages.find((p) => p.id === event.page.id)) next.pages.push(event.page);
          break;
        case "board_page.updated":
          next.pages = next.pages.map((p) => (p.id === event.page.id ? event.page : p));
          break;
        case "board_page.deleted": {
          next.pages = next.pages.filter((p) => p.id !== event.pageId);
          next.canvasObjects = next.canvasObjects.filter((o) => o.pageId !== event.pageId);
          const fallback = [...next.pages].sort((a, b) => a.position - b.position)[0]?.id;
          if (fallback) {
            next.posts = next.posts.map((p) =>
              p.position.pageId === event.pageId
                ? { ...p, position: { ...p.position, pageId: fallback } }
                : p,
            );
          }
          break;
        }
        case "canvas_object.created":
          if (!next.canvasObjects.find((o) => o.id === event.object.id)) {
            next.canvasObjects.push(event.object);
          }
          break;
        case "canvas_object.updated":
          next.canvasObjects = next.canvasObjects.map((o) =>
            o.id === event.object.id ? event.object : o,
          );
          break;
        case "canvas_object.deleted":
          next.canvasObjects = next.canvasObjects.filter((o) => o.id !== event.objectId);
          break;
        case "canvas_object.batch_created":
          for (const obj of event.objects) {
            if (!next.canvasObjects.find((o) => o.id === obj.id)) next.canvasObjects.push(obj);
          }
          break;
        case "sync":
          return event.snapshot;
      }
      return next;
    });
  }, []);

  const { connected } = useBoardSocket(slug, gate.kind === "ok", applyEvent);

  const load = useCallback(async () => {
    setGate({ kind: "loading" });
    try {
      const data = await api.getBoard(slug, {
        share: shareParam,
        section: sectionParam,
      });
      setSnapshot(data);
      setGate({ kind: "ok" });
    } catch (err) {
      const e = err as Error & { status?: number; code?: string; data?: { board?: { title: string } } };
      if (e.code === "password_required") {
        setGate({ kind: "password", title: e.data?.board?.title || slug });
      } else if (e.code === "share_disabled") {
        setGate({ kind: "error", message: e.message || "이 공유 링크는 꺼져 있습니다." });
      } else if (e.code === "private" || e.status === 403) {
        setGate({ kind: "private" });
      } else {
        setGate({ kind: "error", message: e.message || "보드를 불러오지 못했습니다." });
      }
    }
  }, [slug, shareParam, sectionParam]);

  loadRef.current = load;

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!liveNotice) return;
    const t = window.setTimeout(() => setLiveNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [liveNotice]);

  useEffect(() => {
    if (!presentMode) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      return;
    }
    const root = document.documentElement;
    if (!document.fullscreenElement && root.requestFullscreen) {
      void root.requestFullscreen().catch(() => {});
    }
  }, [presentMode]);

  // Columns always needs ≥1 section (Padlet rule)

  // Board-level image paste → open composer with seed files (Padlet-like).
  useEffect(() => {
    if (embed || presentMode || composer.open || showSettings || showShare || showSubmission) return;
    if (snapshot?.board.settings.spotlightPostId) return;
    if (gate.kind !== "ok" || !snapshot?.canWrite) return;
    const frozen = snapshot.board.settings.frozen === true || snapshot.frozen === true;
    if (frozen && !snapshot.isOwner) return;

    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const images = imageFilesFromPasteData(e.clipboardData);
      if (!images.length) return;
      e.preventDefault();
      void ensureDisplayName().then((name) => {
        if (name === null) return;
        setComposer({ open: true, seedFiles: images });
      });
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [
    embed,
    presentMode,
    composer.open,
    showSettings,
    showShare,
    showSubmission,
    gate.kind,
    snapshot?.canWrite,
    snapshot?.isOwner,
    snapshot?.frozen,
    snapshot?.board.settings.frozen,
    snapshot?.board.settings.spotlightPostId,
  ]);

  // Padlet: C opens a new post when not typing.
  useEffect(() => {
    if (embed || presentMode || composer.open || showSettings || showShare || showSubmission || showAiClassroom) return;
    if (snapshot?.board.settings.spotlightPostId) return;
    if (gate.kind !== "ok" || !snapshot?.canWrite) return;
    const frozen = snapshot.board.settings.frozen === true || snapshot.frozen === true;
    if (frozen && !snapshot.isOwner) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "c" && e.key !== "C") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      void ensureDisplayName().then((name) => {
        if (name === null) return;
        setComposer({ open: true });
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    embed,
    presentMode,
    composer.open,
    showSettings,
    showShare,
    showSubmission,
    gate.kind,
    snapshot?.canWrite,
    snapshot?.isOwner,
    snapshot?.frozen,
    snapshot?.board.settings.frozen,
    snapshot?.board.settings.spotlightPostId,
  ]);

  // Padlet: drop files on the board → new post composer.
  useEffect(() => {
    if (embed || presentMode || composer.open || showSettings || showShare || showSubmission) return;
    if (snapshot?.board.settings.spotlightPostId) return;
    if (gate.kind !== "ok" || !snapshot?.canWrite) return;
    const frozen = snapshot.board.settings.frozen === true || snapshot.frozen === true;
    if (frozen && !snapshot.isOwner) return;
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (isTypingTarget(e.target)) return;
      const files = filesFromPasteData(e.dataTransfer);
      if (!files.length) return;
      e.preventDefault();
      void ensureDisplayName().then((name) => {
        if (name === null) return;
        setComposer({ open: true, seedFiles: files });
      });
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [
    embed,
    presentMode,
    composer.open,
    showSettings,
    showShare,
    showSubmission,
    gate.kind,
    snapshot?.canWrite,
    snapshot?.isOwner,
    snapshot?.frozen,
    snapshot?.board.settings.frozen,
    snapshot?.board.settings.spotlightPostId,
  ]);

  useEffect(() => {
    if (!snapshot?.isOwner || !snapshot.board.settings.spotlightPostId) return;
    if (presentMode || composer.open || showSettings || showShare || showSubmission || focusPostId) return;
    const boardId = snapshot.board.id;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      void api.updateBoard(boardId, { settings: { spotlightPostId: null } }).then(({ board: next }) => {
        setSnapshot((prev) => (prev ? { ...prev, board: next } : prev));
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    snapshot?.isOwner,
    snapshot?.board.id,
    snapshot?.board.settings.spotlightPostId,
    presentMode,
    composer.open,
    showSettings,
    showShare,
    showSubmission,
    focusPostId,
  ]);

  useEffect(() => {
    if (!focusPostId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      setFocusPostId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusPostId]);

  useEffect(() => {
    if (gate.kind !== "ok") return;
    function revealAndScroll() {
      const id = decodeURIComponent(location.hash.replace(/^#/, ""));
      if (!id) return;
      setAuthorFilter("");
      setSearch("");
      window.setTimeout(() => {
        const el =
          document.getElementById(`post-${id}`) ||
          document.querySelector(`[data-post-id="${id}"]`);
        if (!(el instanceof HTMLElement)) return;
        el.scrollIntoView({ block: "center", behavior: "smooth" });
        el.classList.add("post-flash");
        window.setTimeout(() => el.classList.remove("post-flash"), 2200);
      }, 80);
    }
    const t = window.setTimeout(revealAndScroll, 200);
    window.addEventListener("hashchange", revealAndScroll);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("hashchange", revealAndScroll);
    };
  }, [gate.kind, snapshot?.posts.length, slug]);

  useEffect(() => {
    if (gate.kind !== "ok" || !snapshot?.isOwner) return;
    void api
      .getDashboard()
      .then(({ boards }) => {
        setCopyTargets(
          boards.filter((b) => b.slug !== slug).map((b) => ({ slug: b.slug, title: b.title })),
        );
      })
      .catch(() => undefined);
  }, [gate.kind, snapshot?.isOwner, slug]);

  useEffect(() => {
    if (gate.kind !== "ok" || !snapshot) return;
    const due = snapshot.posts.some(
      (p) =>
        p.status === "draft" &&
        p.position?.scheduledAt &&
        Date.parse(p.position.scheduledAt) <= Date.now(),
    );
    if (!due) return;
    const t = window.setTimeout(() => void load(), 2000);
    return () => window.clearTimeout(t);
  }, [gate.kind, snapshot, load]);

  useEffect(() => {
    if (!snapshot?.isOwner) return;
    const ends = snapshot.board.settings.timerEndsAt;
    if (!ends || snapshot.board.settings.timerAutoFreeze !== true) return;
    if (snapshot.board.settings.frozen) return;
    const left = Date.parse(ends) - Date.now();
    if (!Number.isFinite(left)) return;
    const epoch = freezeEpoch.current;
    const freeze = () => {
      void api
        .updateBoard(snapshot.board.id, {
          settings: { ...snapshot.board.settings, frozen: true },
        })
        .then(({ board: next }) => {
          if (freezeEpoch.current !== epoch) {
            // A manual freeze/unfreeze superseded this timer request.
            // Re-assert a manual unfreeze so a late timer response cannot
            // leave the server frozen.
            if (freezeDesired.current === false) {
              void api
                .updateBoard(next.id, {
                  settings: {
                    ...next.settings,
                    frozen: false,
                    timerEndsAt: null,
                    timerAutoFreeze: false,
                  },
                })
                .then(({ board: corrected }) => {
                  setSnapshot((prev) =>
                    prev
                      ? { ...prev, board: corrected, frozen: false, canWrite: prev.isOwner }
                      : prev,
                  );
                })
                .catch(() => undefined);
            }
            return;
          }
          setSnapshot((prev) =>
            prev ? { ...prev, board: next, frozen: true, canWrite: prev.isOwner } : prev,
          );
        })
        .catch(() => undefined);
    };
    if (left <= 0) {
      freeze();
      return;
    }
    const t = window.setTimeout(freeze, left);
    return () => window.clearTimeout(t);
  }, [
    snapshot?.isOwner,
    snapshot?.board.id,
    snapshot?.board.settings.timerEndsAt,
    snapshot?.board.settings.timerAutoFreeze,
    snapshot?.board.settings.frozen,
  ]);

  // Columns/rows always need ≥1 section (Padlet rule).
  // Refetch first: format switch already seeds on the server; a second create
  // would duplicate "행 1" / "섹션 1".
  const seedingSections = useRef(false);
  useEffect(() => {
    if (gate.kind !== "ok" || !snapshot || !snapshot.isOwner) return;
    if (!formatRequiresSections(snapshot.board.format)) return;
    if (snapshot.sections.length > 0) return;
    if (seedingSections.current) return;
    seedingSections.current = true;
    const boardId = snapshot.board.id;
    const format = snapshot.board.format;
    void (async () => {
      try {
        const fresh = await api.getBoard(slug, { share: shareParam, section: sectionParam });
        if (fresh.board.id !== boardId) return;
        if (fresh.sections.length > 0) {
          setSnapshot(fresh);
          return;
        }
        const title = format === "rows" ? "행 1" : "섹션 1";
        const { section } = await api.createSection(boardId, title);
        setSnapshot((prev) => {
          if (!prev || prev.sections.find((s) => s.id === section.id)) return prev;
          return { ...prev, sections: [...prev.sections, section] };
        });
      } catch {
        // no-excuse-ok: catch — seed is best-effort; next load retries
      } finally {
        seedingSections.current = false;
      }
    })();
  }, [gate.kind, snapshot, slug, shareParam, sectionParam]);

  useEffect(() => {
    const syncHash = () => setPageHash(window.location.hash);
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [slug]);

  useEffect(() => {
    setInlineComposeKey(null);
    setEditingPostId(null);
    try {
      setLastComposeKey(sessionStorage.getItem(`tboard_compose_section:${slug}`) || null);
    } catch {
      setLastComposeKey(null);
    }
  }, [slug]);

  const hashPostId = postIdFromHash(pageHash);
  const hashTargetReady = Boolean(
    gate.kind === "ok" && hashPostId && snapshot?.posts.some((p) => p.id === hashPostId),
  );

  useEffect(() => {
    if (!hashTargetReady || !hashPostId) return;
    let cancelled = false;
    let hideTimer = 0;
    let frame = 0;
    let attempts = 0;
    const tryReveal = () => {
      if (cancelled) return;
      const el = document.getElementById(hashPostId);
      if (!el) {
        attempts += 1;
        if (attempts < 16) frame = window.requestAnimationFrame(tryReveal);
        return;
      }
      el.scrollIntoView({ block: "center" });
      setHashHighlightId(hashPostId);
      hideTimer = window.setTimeout(() => {
        setHashHighlightId((current) => (current === hashPostId ? null : current));
      }, 2000);
    };
    frame = window.requestAnimationFrame(tryReveal);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(hideTimer);
    };
  }, [hashTargetReady, hashPostId]);

  useEffect(() => {
    if (presentMode) {
      setInlineComposeKey(null);
      setEditingPostId(null);
    }
  }, [presentMode]);

  useEffect(() => {
    if (gate.kind !== "ok" || !snapshot || !snapshot.isOwner) return;
    if (snapshot.board.format !== "sandbox") return;
    if ((snapshot.pages || []).length > 0) return;
    void (async () => {
      try {
        const { page } = await api.createBoardPage(snapshot.board.slug, "01");
        setSnapshot((prev) =>
          prev ? { ...prev, pages: [...(prev.pages || []), page] } : prev,
        );
      } catch {
        // ignore
      }
    })();
  }, [gate.kind, snapshot]);

  async function unlock(e: FormEvent) {
    e.preventDefault();
    try {
      await api.unlockBoard(slug, password);
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "잠금 해제 실패");
    }
  }

  const filteredPosts = useMemo(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    let posts = snapshot.posts;
    if (q) {
      posts = posts.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.body.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          (p.comments ?? []).some((c) => c.body.toLowerCase().includes(q)),
      );
    }
    if (colorFilter) {
      posts = posts.filter((p) => p.color.toLowerCase() === colorFilter.toLowerCase());
    }
    if (statusFilter) {
      posts = posts.filter((p) => p.status === statusFilter);
    }
    if (authorFilter === "__mine__") {
      posts = posts.filter((p) => {
        if (isPostMine(p)) return true;
        if (p.authorKey) return false;
        return Boolean(displayName.trim()) && p.authorName === displayName;
      });
    } else if (authorFilter) {
      posts = posts.filter((p) => p.authorName === authorFilter);
    }
    const sortBy = localSort || snapshot.board.settings.sortBy || "newest";
    posts = [...posts].sort((a, b) => {
      const ap = a.position?.pinned === true ? 0 : 1;
      const bp = b.position?.pinned === true ? 0 : 1;
      if (ap !== bp) return ap - bp;
      if (sortBy === "manual") {
        const ao = a.position?.order ?? Number.MAX_SAFE_INTEGER;
        const bo = b.position?.order ?? Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
        return a.createdAt.localeCompare(b.createdAt);
      }
      if (sortBy === "oldest") return a.createdAt.localeCompare(b.createdAt);
      if (sortBy === "score") {
        const sa = (a.reactions || []).reduce((n, r) => n + r.count, 0);
        const sb = (b.reactions || []).reduce((n, r) => n + r.count, 0);
        return sb - sa;
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
    return posts.filter((p) => {
      if (p.status === "draft") return false;
      if (!snapshot.isOwner && p.position?.hidden === true) return false;
      if (!snapshot.isOwner && p.status === "pending" && !isPostMine(p)) return false;
      return true;
    });
  }, [snapshot, search, authorFilter, colorFilter, statusFilter, localSort, displayName]);

  const layoutModel = useMemo(() => {
    if (!snapshot) return { sections: [], posts: filteredPosts };
    const sorted = [...snapshot.sections].sort((a, b) => a.position - b.position);
    return layoutWithoutSearchOnlyArchive({
      sections: sorted,
      posts: filteredPosts,
      searchQuery: search,
      revealPostId: hashPostId,
    });
  }, [snapshot, filteredPosts, search, hashPostId]);

  async function saveDisplayName(name: string) {
    setName(name);
    setDisplayName(name);
  }

  async function ensureDisplayName(): Promise<string | null> {
    if (!snapshot || snapshot.isOwner) return displayName;
    if (!isRequireDisplayName(snapshot.board.settings)) return displayName;
    if (!isBlankAuthorName(displayName)) return displayName;
    const name = await askText({
      title: "이름",
      message: "이 보드는 이름이 있어야 글을 올릴 수 있습니다.",
      label: "이름",
      placeholder: "실명 또는 별명",
      confirmLabel: "확인",
      required: true,
    });
    if (!name || isBlankAuthorName(name)) return null;
    saveDisplayName(name.trim());
    return name.trim();
  }

  async function authorNameForGuestCreate(raw: string | undefined): Promise<string | null> {
    if (!snapshot || snapshot.isOwner) return normalizeAuthorName(raw || displayName);
    const candidate = (raw || displayName || "").trim();
    const required =
      Boolean(snapshot.board.settings.requireAuthorName) ||
      isRequireDisplayName(snapshot.board.settings);
    if (required && isBlankAuthorName(candidate)) {
      const asked = await ensureDisplayName();
      if (!asked || isBlankAuthorName(asked)) return null;
      const name = asked.trim();
      saveDisplayName(name);
      return name;
    }
    const name = normalizeAuthorName(raw || displayName);
    if (!isBlankAuthorName(name) && name !== displayName) saveDisplayName(name);
    return name;
  }

  if (gate.kind === "loading") {
    return (
      <div className="app-shell board-skel" aria-busy="true" aria-label="보드 불러오는 중">
        <div className="skeleton skeleton-bar" />
        <div className="board-skel-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton skeleton-post" />
          ))}
        </div>
      </div>
    );
  }
  if (gate.kind === "private") {
    return (
      <div className="app-shell center">
        <div className="panel" style={{ padding: "1.5rem", textAlign: "center" }}>
          <h1>비공개 보드</h1>
          <p>공유 링크로 열어야 볼 수 있습니다.</p>
          {!embed ? <Link to="/login">로그인</Link> : null}
        </div>
      </div>
    );
  }
  if (gate.kind === "password") {
    return (
      <div className="app-shell center">
        <form
          className="panel form-stack"
          style={{ padding: "1.25rem", width: "min(380px, 100%)" }}
          onSubmit={unlock}
        >
          <h1 style={{ margin: 0 }}>{gate.title}</h1>
          <p style={{ color: "var(--muted)", margin: 0 }}>보드 비밀번호를 입력하세요.</p>
          <div className="field">
            <label>비밀번호</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </div>
          <button className="btn" type="submit" style={{ width: "100%" }}>
            입장
          </button>
        </form>
      </div>
    );
  }
  if (gate.kind === "error") {
    return <div className="app-shell center">{gate.message}</div>;
  }
  if (!snapshot) return null;

  const { board, canWrite, canComment, isOwner } = snapshot;
  const spotlightId = board.settings.spotlightPostId || null;
  const spotlightPost = spotlightId
    ? snapshot.posts.find((p) => p.id === spotlightId && p.status !== "draft") ?? null
    : null;
  const focusPost = focusPostId
    ? snapshot.posts.find((p) => p.id === focusPostId) ?? null
    : null;
  const focusUrl = focusPost ? focusFrameUrl(focusPost) : null;
  async function setSpotlight(postId: string | null) {
    const { board: next } = await api.updateBoard(board.id, {
      settings: { spotlightPostId: postId },
    });
    setSnapshot((prev) => (prev ? { ...prev, board: next } : prev));
    if (postId) setPresentMode(false);
  }
  function drawSpotlight() {
    if (!snapshot) return;
    const id = pickRandomSpotlightId(snapshot.posts, spotlightId);
    if (id) void setSpotlight(id);
  }
  // Prefer settings (board.updated) so freeze UI updates without full reload.
  const frozen = board.settings.frozen === true || snapshot.frozen === true;
  const commentsEnabled = isCommentsEnabled(board.settings);
  const reactionsMode = getReactionsMode(board.settings);
  const showTimestamps = isShowTimestamps(board.settings);
  // Guests lose write chrome when frozen (server also clears canWrite); owner keeps canWrite.
  // FAB / composer / section chrome: canWrite only. Comment form uses canComment separately.
  const showWriteChrome = Boolean(canWrite) && (!frozen || isOwner);
  // canComment from server + commentsEnabled from settings (WS board.updated may lag canComment).
  // Freeze: guests blocked; owner still comments only when commentsEnabled.

  const showCommentChrome =
    Boolean(canComment) && commentsEnabled && (!frozen || isOwner);

  async function toggleFreeze(nextFrozen: boolean): Promise<boolean> {
    if (!isOwner) return false;
    const epoch = ++freezeEpoch.current;
    freezeDesired.current = nextFrozen;
    const settings = {
      ...board.settings,
      frozen: nextFrozen,
      // Manual unfreeze owns the timer: otherwise an expired auto-freeze
      // timer would immediately freeze the board again.
      ...(nextFrozen ? {} : { timerEndsAt: null, timerAutoFreeze: false }),
    };
    try {
      const { board: next } = await api.updateBoard(board.id, { settings });
      if (freezeEpoch.current !== epoch) return true;
      const nowFrozen = next.settings.frozen === true;
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              board: next,
              frozen: nowFrozen,
              canWrite: prev.isOwner ? prev.canWrite : nowFrozen ? false : prev.canWrite,
              canComment: prev.isOwner ? prev.canComment : nowFrozen ? false : prev.canComment,
            }
          : prev,
      );
      return true;
    } catch {
      return false;
    }
  }

  function onBoardDoubleClick(event: ReactMouseEvent<HTMLElement>) {
    if (embed || presentMode || !showWriteChrome) return;
    if (board.format === "map" || board.format === "sandbox") return;
    if (event.defaultPrevented || event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (
      target.closest(
        [
          ".post-card",
          ".inline-composer",
          ".board-bar",
          ".modal-backdrop",
          ".board-tool-panel",
          ".col-head",
          ".sec-head-row",
          ".stream-head",
          ".tl-head",
          "button",
          "a",
          "input",
          "textarea",
          "select",
          "summary",
          "label",
          "nav",
          "header",
          "[role='button']",
          "[role='link']",
          "[contenteditable='true']",
        ].join(","),
      )
    ) {
      return;
    }
    // Double-clicking blank layout space can select formatting whitespace.
    // Only protect a real text selection, not a newline-only selection.
    if (window.getSelection()?.toString().trim()) return;

    const sectionNode = target.closest<HTMLElement>("[data-section-id]");
    const rawSection = sectionNode?.dataset.sectionId ?? null;
    let sectionId =
      rawSection && rawSection !== "all" && rawSection !== "default" ? rawSection : null;
    if (sectionId && !(snapshot?.sections.some((section) => section.id === sectionId) ?? false)) {
      sectionId = null;
    }

    void ensureDisplayName().then((name) => {
      if (name === null) return;
      setInlineComposeKey(null);
      setComposer({ open: true, sectionId });
    });
  }

  async function deleteCard(post: Post) {
    const ok = await confirm({
      title: "포스트 삭제",
      message: "삭제할까요?",
      confirmLabel: "삭제",
      danger: true,
    });
    if (!ok) return;
    await api.deletePost(post.id);
  }

  function applyPoll(postId: string, poll: PollView) {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            posts: prev.posts.map((p) => (p.id === postId ? { ...p, poll } : p)),
          }
        : prev,
    );
  }

  async function applyReaction(postId: string, emoji: string): Promise<boolean> {
    if (frozen && !isOwner) return false;
    const post = snapshot?.posts.find((item) => item.id === postId);
    if (!post) return false;
    const previous = (post.reactions ?? []).map((row) => ({ ...row }));
    const version = (reactionVersions.current.get(postId) ?? 0) + 1;
    reactionVersions.current.set(postId, version);

    // Update the viewer's reaction immediately; reconcile with the server
    // response, or restore this post's prior row set if the request fails.
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            posts: prev.posts.map((item) =>
              item.id === postId
                ? { ...item, reactions: toggleReactionLocally(item.reactions, emoji) }
                : item,
            ),
          }
        : prev,
    );

    try {
      const { reactions } = await api.toggleReaction(postId, emoji);
      if (reactionVersions.current.get(postId) !== version) return true;
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((item) =>
                item.id === postId ? { ...item, reactions } : item,
              ),
            }
          : prev,
      );
      return true;
    } catch {
      if (reactionVersions.current.get(postId) !== version) return false;
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((item) =>
                item.id === postId ? { ...item, reactions: previous } : item,
              ),
            }
          : prev,
      );
      return false;
    }
  }

  async function applyPostColor(post: Post, color: string): Promise<boolean> {
    if (!canManagePost(post, { isOwner, canWrite })) return false;
    const previousColor = post.color || "#ffffff";
    const version = (colorVersions.current.get(post.id) ?? 0) + 1;
    colorVersions.current.set(post.id, version);
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            posts: prev.posts.map((item) =>
              item.id === post.id ? { ...item, color } : item,
            ),
          }
        : prev,
    );
    try {
      await api.updatePost(post.id, { color });
      return true;
    } catch {
      if (colorVersions.current.get(post.id) === version) {
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                posts: prev.posts.map((item) =>
                  item.id === post.id ? { ...item, color: previousColor } : item,
                ),
              }
            : prev,
        );
      }
      return false;
    }
  }
  const sections = [...snapshot.sections].sort((a, b) => a.position - b.position);
  const sortBy = localSort || board.settings.sortBy || "newest";
  const authorNames = [
    ...new Set(snapshot.posts.map((p) => p.authorName).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, "ko"));
  const wallpaper = board.wallpaper || "";
  const boardBgStyle: CSSProperties = {
    ...wallpaperStyleProps(wallpaper),
    ...(isWallpaperImage(wallpaper) ? { backgroundAttachment: "fixed" } : {}),
    minHeight: "100dvh",
  };

  const facetOn = Boolean(authorFilter || colorFilter || statusFilter);
  const searchStatus = boardSearchStatus(search, layoutModel.posts.length, facetOn);
  const clearSearchAndFilters = () => {
    document.getElementById("board-search-toggle")?.focus();
    setSearch("");
    setAuthorFilter("");
    setColorFilter("");
    setStatusFilter("");
  };
  const printSupported = !embed && isPrintSupportedFormat(board.format);
  const openPrint = printSupported ? () => {
    setShowShare(false);
    setPrintBoardId(board.id);
  } : undefined;

  function jumpToLiveNotice() {
    const id = liveNotice?.postId;
    setLiveUnread(0);
    setLiveNotice(null);
    if (!id) return;
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ block: "center" });
      setHashHighlightId(id);
      window.setTimeout(() => {
        setHashHighlightId((current) => (current === id ? null : current));
      }, 2000);
    } else {
      window.location.hash = `#${id}`;
    }
  }

  const submissionSummary = summarizeRoster(snapshot.posts, rosterText);

  return (
    <div
      className={[
        "app-shell",
        "board-page",
        !embed ? "board-with-toolbar" : "",
        board.format === "map" ? "board-page-map" : "",
        board.format === "sandbox" ? "board-page-sandbox" : "",
        presentMode ? "board-page-present" : "",
        board.settings.cardSize === "s"
          ? "board-card-s"
          : board.settings.cardSize === "l"
            ? "board-card-l"
            : "",
        board.settings.font === "serif"
          ? "board-font-serif"
          : board.settings.font === "rounded"
            ? "board-font-rounded"
            : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={boardBgStyle}
    >
      {!embed ? (
        <BoardBar
          snapshot={snapshot}
          connected={connected}
          search={search}
          onSearch={setSearch}
          displayName={displayName}
          onDisplayName={saveDisplayName}
          presentMode={presentMode}
          onTogglePresent={() => setPresentMode((v) => !v)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenShare={() => setShowShare(true)}
          onOpenAiClassroom={isOwner ? () => setShowAiClassroom(true) : undefined}
          onBoardUpdated={(next) => setSnapshot((prev) => (prev ? { ...prev, board: next } : prev))}
          sortBy={sortBy}
          onSortBy={(v) => {
            setLocalSort(v);
            if (isOwner) {
              void api.updateBoard(board.id, {
                settings: { ...board.settings, sortBy: v },
              }).then(({ board: next }) => {
                setSnapshot((prev) => (prev ? { ...prev, board: next } : prev));
              });
            }
          }}
          authorFilter={authorFilter}
          authorNames={authorNames}
          onAuthorFilter={setAuthorFilter}
          colorFilter={colorFilter}
          onColorFilter={setColorFilter}
          statusFilter={statusFilter}
          onStatusFilter={setStatusFilter}
          onTimerStart={
            isOwner
              ? (minutes, autoFreeze) => {
                  const timerEndsAt = new Date(Date.now() + minutes * 60_000).toISOString();
                  void api
                    .updateBoard(board.id, {
                      settings: { ...board.settings, timerEndsAt, timerAutoFreeze: autoFreeze },
                    })
                    .then(({ board: next }) => {
                      setSnapshot((prev) => (prev ? { ...prev, board: next } : prev));
                    });
                }
              : undefined
          }
          onTimerStop={
            isOwner
              ? () => {
                  void api
                    .updateBoard(board.id, {
                      settings: { ...board.settings, timerEndsAt: null },
                    })
                    .then(({ board: next }) => {
                      setSnapshot((prev) => (prev ? { ...prev, board: next } : prev));
                    });
                }
              : undefined
          }
          onRandomSpotlight={isOwner ? drawSpotlight : undefined}
          onOpenSubmission={isOwner ? () => setShowSubmission(true) : undefined}
          onToggleFreeze={isOwner ? toggleFreeze : undefined}
          submissionSummary={isOwner ? submissionSummary : null}
        />
      ) : null}

      {liveNotice && !presentMode ? (
        <button type="button" className="board-live-toast" onClick={jumpToLiveNotice}>
          {liveNotice.text}
        </button>
      ) : null}
      {liveUnread > 0 && !presentMode ? (
        <button
          type="button"
          className="btn secondary board-live-badge"
          title="새 활동으로 이동"
          onClick={jumpToLiveNotice}
        >
          새 활동 {liveUnread > 99 ? "99+" : liveUnread}
        </button>
      ) : null}

      {frozen ? (
        <div className="board-frozen-banner" role="status">
          학생 참여가 잠겨 있어요. 새 글과 댓글을 쓸 수 없어요.
          {isOwner ? " 교사는 계속 편집할 수 있어요." : ""}
        </div>
      ) : null}

      {!isOwner && snapshot.shareMode === "submit" ? (
        <div className="board-class-banner" role="status">
          개별 제출 모드예요. 내 글만 보이고 친구 글은 보이지 않아요.
        </div>
      ) : null}
      {submitAck ? (
        <div className="board-submit-ack" role="status">
          <strong>제출되었습니다</strong>
          <p>다른 사람 글은 계속 숨겨집니다. 한 장 더 올리거나 내 글만 볼 수 있습니다.</p>
          <div className="board-submit-ack-actions">
            {showWriteChrome ? (
              <button type="button" className="btn" onClick={() => {
                setSubmitAck(false);
                setComposer({ open: true });
              }}>
                글 하나 더 쓰기
              </button>
            ) : null}
            <button type="button" className="btn secondary" onClick={() => setSubmitAck(false)}>
              내 글 보기
            </button>
          </div>
        </div>
      ) : null}
      {!isOwner && snapshot.breakoutSectionId ? (
        <div className="board-class-banner" role="status">
          모둠 링크입니다. 「{sections.find((s) => s.id === snapshot.breakoutSectionId)?.title || "섹션"}」만
          열려 있습니다.
        </div>
      ) : null}

      {searchStatus ? (
        <div className="board-search-status">
          <span role="status">{searchStatus}</span>
          <button type="button" className="btn ghost" onClick={clearSearchAndFilters}>
            검색·필터 초기화
          </button>
        </div>
      ) : null}

      <CollapsedSectionsProvider boardId={board.id}>
      <main
        className="board-main"
        id="board-main"
        tabIndex={-1}
        onDoubleClick={onBoardDoubleClick}
      >
      <BoardLayout
        board={board}
        sections={layoutModel.sections}
        posts={layoutModel.posts}
        searchQuery={search.trim() ? search : facetOn ? "filter" : ""}
        connections={snapshot.connections}
        canWrite={showWriteChrome}
        isOwner={isOwner}
        onAdd={async (sectionId, position, opts) => {
          const name = await ensureDisplayName();
          if (name === null) return;
          setInlineComposeKey(null);
          setComposer({ open: true, sectionId, position, draftTitle: opts?.title });
        }}
        inlineCompose={
          showWriteChrome && !presentMode
            ? {
                sectionKey: inlineComposeKey,
                boardSlug: slug,
                lastKey: lastComposeKey,
                authorName: displayName,
                onStart: (key) => {
                  setComposer({ open: false });
                  setEditingPostId(null);
                  setInlineComposeKey(key);
                  setLastComposeKey(key);
                  try {
                    sessionStorage.setItem(`tboard_compose_section:${slug}`, key);
                  } catch {
                    /* ignore quota */
                  }
                },
                onCancel: () => setInlineComposeKey(null),
                onSubmit: async ({ sectionId, title, body, attachments, authorName }) => {
                  if ((board.settings.customFields ?? []).some((def) => def.required === true)) {
                    const typed = (authorName || "").trim();
                    if (!isBlankAuthorName(typed)) saveDisplayName(typed);
                    setInlineComposeKey(null);
                    setComposer({
                      open: true,
                      sectionId,
                      draftTitle: title,
                      draftBody: body,
                      draftAttachments: attachments,
                    });
                    return;
                  }
                  const name = await authorNameForGuestCreate(authorName);
                  if (!name) throw new Error("이름을 입력해 주세요.");
                  const key = sectionId || "default";
                  const inSection = snapshot.posts.filter(
                    (p) => (p.sectionId || "default") === key,
                  );
                  const orders = inSection
                    .map((p) => p.position?.order)
                    .filter((n): n is number => typeof n === "number");
                  const order = orders.length ? Math.min(...orders) - 1 : 0;
                  await api.createPost(slug, {
                    title,
                    body,
                    color: "#ffffff",
                    authorName: name,
                    sectionId: snapshot.breakoutSectionId || sectionId,
                    attachments,
                    position: { order },
                  });
                  setInlineComposeKey(null);
                  if (!snapshot.isOwner && snapshot.shareMode === "submit") setSubmitAck(true);
                },
                onExpand: ({ sectionId, title, body, attachments, authorName }) => {
                  if (authorName) saveDisplayName(authorName);
                  setInlineComposeKey(null);
                  setComposer({
                    open: true,
                    sectionId,
                    draftTitle: title,
                    draftBody: body,
                    draftAttachments: attachments,
                  });
                },
              }
            : undefined
        }
        onEdit={(post) => {
          if (!canManagePost(post, { isOwner, canWrite })) return;
          setEditingPostId(null);
          setInlineComposeKey(null);
          setComposer({ open: true, edit: post, sectionId: post.sectionId });
        }}
        onDelete={async (post) => {
          if (!canManagePost(post, { isOwner, canWrite })) return;
          const ok = await confirm({
            title: "포스트 삭제",
            message: "포스트를 삭제할까요?",
            confirmLabel: "삭제",
            danger: true,
          });
          if (!ok) return;
          await api.deletePost(post.id);
        }}
        onDuplicate={
          canWrite
            ? async (post) => {
                if (!canManagePost(post, { isOwner, canWrite })) return;
                const pos = post.position || {};
                const offset = 28;
                await api.createPost(slug, {
                  title: post.title,
                  body: post.body,
                  color: post.color,
                  authorName: displayName || post.authorName || "익명",
                  sectionId: post.sectionId,
                  attachments: (post.attachments || []).map((a) => ({
                    key: a.key,
                    name: a.name,
                    type: a.type,
                    size: a.size,
                    poll: a.poll,
                    preview: a.preview,
                    url: a.url,
                  })),
                  fields: post.fields ? { ...post.fields } : undefined,
                  position: {
                    ...pos,
                    x: typeof pos.x === "number" ? pos.x + offset : pos.x,
                    y: typeof pos.y === "number" ? pos.y + offset : pos.y,
                    order: Date.now(),
                    z: (typeof pos.z === "number" ? pos.z : 0) + 1,
                  },
                });
              }
            : undefined
        }
        onApprove={async (post) => api.approvePost(post.id)}
        onReact={(post, emoji) => applyReaction(post.id, emoji)}
        onComment={async (post, body) => {
          if (
            (board.settings.requireAuthorName || isRequireDisplayName(board.settings)) &&
            isBlankAuthorName(displayName)
          ) {
            const name = await ensureDisplayName();
            if (name === null) return;
          }
          await api.addComment(post.id, { body, authorName: displayName || "익명" });
        }}
        onMovePost={async (post, patch) => {
          if (!canManagePost(post, { isOwner, canWrite })) return undefined;
          const pos = patch.position as Record<string, unknown> | undefined;
          const nextSection =
            "sectionId" in patch ? (patch.sectionId as string | null) : undefined;
          if ((pos && typeof pos === "object") || nextSection !== undefined) {
            setSnapshot((prev) =>
              prev
                ? {
                    ...prev,
                    posts: prev.posts.map((p) =>
                      p.id === post.id
                        ? {
                            ...p,
                            ...(nextSection !== undefined ? { sectionId: nextSection } : {}),
                            ...(pos && typeof pos === "object"
                              ? { position: { ...p.position, ...pos } }
                              : {}),
                          }
                        : p,
                    ),
                  }
                : prev,
            );
          }
          try {
            return await api.updatePost(post.id, patch as Parameters<typeof api.updatePost>[1]);
          } catch (err) {
            setSnapshot((prev) =>
              prev
                ? { ...prev, posts: prev.posts.map((p) => (p.id === post.id ? post : p)) }
                : prev,
            );
            throw err;
          }
        }}
        onPatchSettings={
          isOwner
            ? async (patch) => {
                const { board: next } = await api.updateBoard(board.id, {
                  settings: { ...board.settings, ...patch },
                });
                setSnapshot((prev) =>
                  prev
                    ? {
                        ...prev,
                        board: next,
                        frozen: next.settings?.frozen === true,
                      }
                    : prev,
                );
              }
            : undefined
        }
        onReorderPosts={
          isOwner
            ? async (placements) => {
                const byId = new Map(placements.map((p) => [p.id, p]));
                setSnapshot((prev) => {
                  if (!prev) return prev;
                  const nextSettings =
                    prev.board.settings.sortBy === "manual"
                      ? prev.board.settings
                      : { ...prev.board.settings, sortBy: "manual" as const };
                  return {
                    ...prev,
                    board: { ...prev.board, settings: nextSettings },
                    posts: prev.posts.map((p) => {
                      const u = byId.get(p.id);
                      if (!u) return p;
                      return {
                        ...p,
                        sectionId: u.sectionId,
                        position: { ...p.position, order: u.order },
                      };
                    }),
                    sections: [...prev.sections].sort((a, b) => a.position - b.position),
                  };
                });
                if (board.settings.sortBy !== "manual") {
                  await api.updateBoard(board.id, {
                    settings: { ...board.settings, sortBy: "manual" },
                  });
                }
                await Promise.all(
                  placements.map((p) => {
                    const cur = snapshot.posts.find((x) => x.id === p.id);
                    if (
                      cur &&
                      cur.sectionId === p.sectionId &&
                      (cur.position?.order ?? null) === p.order
                    ) {
                      return Promise.resolve();
                    }
                    return api.updatePost(p.id, {
                      sectionId: p.sectionId,
                      position: { order: p.order },
                    });
                  }),
                );
              }
            : undefined
        }
        onAddSection={
          isOwner
            ? async () => {
                const noun = sectionUnitLabel(board.format);
                const title = await askText({
                  title: `${noun} 추가`,
                  label: `${noun} 이름`,
                  defaultValue: `새 ${noun}`,
                  confirmLabel: "추가",
                });
                if (!title) return;
                const { section } = await api.createSection(board.id, title);
                setSnapshot((prev) => {
                  if (!prev || prev.sections.find((s) => s.id === section.id)) return prev;
                  return { ...prev, sections: [...prev.sections, section] };
                });
              }
            : undefined
        }
        onRenameSection={
          isOwner
            ? async (sectionId, title) => {
                await api.updateSection(sectionId, { title });
              }
            : undefined
        }
        onDeleteSection={
          isOwner
            ? async (sectionId) => {
                const noun = sectionUnitLabel(board.format);
                const ok = await confirm({
                  title: `${noun} 삭제`,
                  message: `이 ${noun}을 삭제할까요? 포스트는 남습니다.`,
                  confirmLabel: "삭제",
                  danger: true,
                });
                if (!ok) return;
                await api.deleteSection(sectionId);
              }
            : undefined
        }
        onReorderSections={
          isOwner
            ? async (ids) => {
                setSnapshot((prev) => {
                  if (!prev) return prev;
                  const map = new Map(prev.sections.map((s) => [s.id, s]));
                  const next = ids
                    .map((id, position) => {
                      const s = map.get(id);
                      return s ? { ...s, position } : null;
                    })
                    .filter(Boolean) as typeof prev.sections;
                  const leftovers = prev.sections.filter((s) => !ids.includes(s.id));
                  return { ...prev, sections: [...next, ...leftovers] };
                });
                await api.reorderSections(board.id, ids);
              }
            : undefined
        }
        onConnect={
          canWrite
            ? async (from, to) => api.createConnection(slug, from, to)
            : undefined
        }
        pages={snapshot.pages || []}
        canvasObjects={snapshot.canvasObjects || []}
        {...sandboxActions}
        onReorderPages={
          sandboxActions.onReorderPages
            ? async (ids) => {
                setSnapshot((prev) => {
                  if (!prev) return prev;
                  const map = new Map((prev.pages || []).map((p) => [p.id, p]));
                  const pages = ids
                    .map((id, position) => {
                      const p = map.get(id);
                      return p ? { ...p, position } : null;
                    })
                    .filter(Boolean) as NonNullable<typeof prev.pages>;
                  return { ...prev, pages };
                });
                await sandboxActions.onReorderPages!(ids);
              }
            : undefined
        }
        renderPost={(post, extra) =>
          <PostCard
            key={post.id}
            post={post}
            canWrite={canWrite}
            frozen={frozen}
            canComment={showCommentChrome}
            isOwner={isOwner}
            attribution={board.settings.attribution !== false}
            showTimestamps={showTimestamps}
            reactionsMode={reactionsMode}
            commentsEnabled={commentsEnabled}
            customFields={board.settings.customFields}
            onOpen={() => setFocusPostId(post.id)}
            onEdit={() => {
              setEditingPostId(null);
              setComposer({ open: true, edit: post, sectionId: post.sectionId });
            }}
            onColorChange={(color) => void applyPostColor(post, color)}
            onAuthorChange={async (authorName) => {
              await api.updatePost(post.id, { authorName });
            }}
            onDelete={() => void deleteCard(post)}
            onSpotlight={
              isOwner && post.status !== "draft"
                ? () => {
                    void setSpotlight(board.settings.spotlightPostId === post.id ? null : post.id);
                  }
                : undefined
            }
            spotlightOn={board.settings.spotlightPostId === post.id}
            onTogglePin={() => {
              if (!canManagePost(post, { isOwner, canWrite })) return;
              const pinned = post.position?.pinned !== true;
              setSnapshot((prev) =>
                prev
                  ? {
                      ...prev,
                      posts: prev.posts.map((p) =>
                        p.id === post.id
                          ? { ...p, position: { ...p.position, pinned } }
                          : p,
                      ),
                    }
                  : prev,
              );
              void api.updatePost(post.id, { position: { pinned } });
            }}
            onMoveSection={
              sections.length
                ? (sectionId) => {
                    if (!canManagePost(post, { isOwner, canWrite })) return;
                    setSnapshot((prev) =>
                      prev
                        ? {
                            ...prev,
                            posts: prev.posts.map((p) =>
                              p.id === post.id ? { ...p, sectionId } : p,
                            ),
                          }
                        : prev,
                    );
                    void api.updatePost(post.id, { sectionId });
                  }
                : undefined
            }
            onAuthorClick={(name) =>
              setAuthorFilter((cur) => (cur === name ? "" : name))
            }
            onToggleHidden={() => {
              if (!canManagePost(post, { isOwner, canWrite })) return;
              const hidden = post.position?.hidden !== true;
              setSnapshot((prev) =>
                prev
                  ? {
                      ...prev,
                      posts: prev.posts.map((p) =>
                        p.id === post.id
                          ? { ...p, position: { ...p.position, hidden } }
                          : p,
                      ),
                    }
                  : prev,
              );
              void api.updatePost(post.id, { position: { hidden } });
            }}
            copyTargets={isOwner ? copyTargets : undefined}
            onCopyToBoard={
              isOwner
                ? (targetSlug) => {
                    void api.createPost(targetSlug, {
                      title: post.title,
                      body: post.body,
                      color: post.color,
                      authorName: displayName || post.authorName || "익명",
                      attachments: (post.attachments || []).map((a) => ({
                        key: a.key,
                        name: a.name,
                        type: a.type,
                        size: a.size,
                        poll: a.poll,
                        preview: a.preview,
                        url: a.url,
                      })),
                      fields: post.fields ? { ...post.fields } : undefined,
                    });
                  }
                : undefined
            }
            sections={sections}
            onDuplicate={
              canManagePost(post, { isOwner, canWrite })
                ? async () => {
                    const pos = post.position || {};
                    const offset = 28;
                    await api.createPost(slug, {
                      title: post.title,
                      body: post.body,
                      color: post.color,
                      authorName: displayName || post.authorName || "익명",
                      sectionId: post.sectionId,
                      attachments: (post.attachments || []).map((a) => ({
                        key: a.key,
                        name: a.name,
                        type: a.type,
                        size: a.size,
                        poll: a.poll,
                        preview: a.preview,
                        url: a.url,
                      })),
                      fields: post.fields ? { ...post.fields } : undefined,
                      position: {
                        ...pos,
                        x: typeof pos.x === "number" ? pos.x + offset : pos.x,
                        y: typeof pos.y === "number" ? pos.y + offset : pos.y,
                        order: Date.now(),
                        z: (typeof pos.z === "number" ? pos.z : 0) + 1,
                      },
                    });
                  }
                : undefined
            }
            onApprove={async () => api.approvePost(post.id)}
            onReact={(emoji) => void applyReaction(post.id, emoji)}
            onComment={async (body) => {
              if (
                (board.settings.requireAuthorName || isRequireDisplayName(board.settings)) &&
                isBlankAuthorName(displayName)
              ) {
                const name = await ensureDisplayName();
                if (name === null) return;
              }
              return api.addComment(post.id, { body, authorName: displayName || "익명" });
            }}
            onDeleteComment={
              isOwner
                ? async (commentId) => {
                    await api.deleteComment(commentId);
                  }
                : undefined
            }
            onPollUpdated={(poll) => applyPoll(post.id, poll)}
            {...extra}
            permalink={slug}
            className={[
              post.position?.pinned ? "is-pinned" : "",
              post.id === hashHighlightId ? "is-hash-target" : "",
              extra?.className ?? "",
            ]
              .filter(Boolean)
              .join(" ")}
          />
        }
      />
      {snapshot.posts.some((p) => p.status === "draft" && (isOwner || isPostMine(p))) ? (
        <div className="draft-tray" role="status">
          {snapshot.posts
            .filter((p) => p.status === "draft" && (isOwner || isPostMine(p)))
            .map((d) => (
              <button
                key={d.id}
                type="button"
                className="btn secondary draft-chip"
                onClick={() => setComposer({ open: true, edit: d, sectionId: d.sectionId })}
              >
                {d.position?.scheduledAt
                  ? `예약 · ${d.title || "제목 없음"}`
                  : `초안 · ${d.title || "제목 없음"}`}
              </button>
            ))}
        </div>
      ) : null}
      </main>
      {printSupported ? (
        <BoardPrint
          key={board.id}
          board={board}
          sections={layoutModel.sections}
          posts={layoutModel.posts}
          open={printBoardId === board.id}
          onClose={() => setPrintBoardId(null)}
        />
      ) : null}
      {presentMode ? (
        <PresentSlideshow
          posts={filteredPosts}
          startId={decodeURIComponent(location.hash.replace(/^#/, "")) || undefined}
          onClose={() => setPresentMode(false)}
          renderSlide={(post) => (
            <PostCard
              post={post}
              canWrite={false}
              frozen={frozen}
              canComment={false}
              isOwner={false}
              attribution={board.settings.attribution !== false}
              showTimestamps={showTimestamps}
              reactionsMode="off"
              commentsEnabled={false}
              customFields={board.settings.customFields}
              onEdit={() => undefined}
              onDelete={() => undefined}
              onApprove={() => undefined}
              onReact={() => undefined}
              onComment={() => undefined}
              permalink={slug}
            />
          )}
        />
      ) : null}
      {focusPost ? (
        <div className="post-focus" role="dialog" aria-modal="true" aria-label="포스트">
          <div className="post-focus-bar">
            <strong>{focusPost.title || "포스트"}</strong>
            <span className="post-focus-actions">
              {focusUrl ? (
                <a className="btn secondary" href={focusUrl} target="_blank" rel="noreferrer">
                  원본
                </a>
              ) : null}
              <button type="button" className="btn secondary" onClick={() => setFocusPostId(null)}>
                닫기
              </button>
            </span>
          </div>
          <div className="post-focus-card">
            <PostCard
              post={focusPost}
              expanded
              canWrite={showWriteChrome}
              frozen={frozen}
              canComment={showCommentChrome}
              isOwner={isOwner}
              attribution={board.settings.attribution !== false}
              showTimestamps={showTimestamps}
              reactionsMode={reactionsMode}
              commentsEnabled={commentsEnabled}
              customFields={board.settings.customFields}
              onEdit={() => {
                setComposer({ open: true, edit: focusPost, sectionId: focusPost.sectionId });
              }}
              onColorChange={(color) => void applyPostColor(focusPost, color)}
              onDelete={() => void deleteCard(focusPost)}
              onApprove={() => api.approvePost(focusPost.id)}
              onReact={(emoji) => void applyReaction(focusPost.id, emoji)}
              onComment={(body) =>
                api.addComment(focusPost.id, { body, authorName: displayName || "익명" })
              }
              onPollUpdated={(poll) => applyPoll(focusPost.id, poll)}
              sections={sections}
            />
          </div>
        </div>
      ) : null}
      {spotlightPost ? (
        <div className="spotlight-layer" role="dialog" aria-modal="true" aria-label="스포트라이트">
          <div className="spotlight-bar">
            <span>스포트라이트</span>
            {isOwner ? (
              <>
                <button type="button" className="btn secondary" onClick={drawSpotlight}>
                  다시 뽑기
                </button>
                <button type="button" className="btn secondary" onClick={() => void setSpotlight(null)}>
                  끄기
                </button>
              </>
            ) : null}
          </div>
          <div className="spotlight-card">
            <PostCard
              post={spotlightPost}
              canWrite={showWriteChrome}
              frozen={frozen}
              canComment={showCommentChrome}
              isOwner={isOwner}
              attribution={board.settings.attribution !== false}
              showTimestamps={showTimestamps}
              reactionsMode={reactionsMode}
              commentsEnabled={commentsEnabled}
              customFields={board.settings.customFields}
              permalink={slug}
              spotlightOn
              onSpotlight={isOwner ? () => void setSpotlight(null) : undefined}
              onEdit={() => {
                setComposer({ open: true, edit: spotlightPost, sectionId: spotlightPost.sectionId });
              }}
              onColorChange={(color) => void applyPostColor(spotlightPost, color)}
              onDelete={() => void deleteCard(spotlightPost)}
              onApprove={() => api.approvePost(spotlightPost.id)}
              onReact={(emoji) => void applyReaction(spotlightPost.id, emoji)}
              onComment={(body) =>
                api.addComment(spotlightPost.id, { body, authorName: displayName || "익명" })
              }
              onPollUpdated={(poll) => applyPoll(spotlightPost.id, poll)}
              sections={sections}
            />
          </div>
        </div>
      ) : spotlightId && isOwner ? (
        <button type="button" className="spotlight-stale" onClick={() => void setSpotlight(null)}>
          스포트라이트 끄기
        </button>
      ) : null}
      </CollapsedSectionsProvider>

      {composer.open ? (
        <ComposerModal
          colors={[...POST_COLORS]}
          initial={composer.edit || undefined}
          draftTitle={composer.draftTitle}
          draftBody={composer.draftBody}
          draftAttachments={composer.draftAttachments}
          defaultAuthorName={displayName}
          seedFiles={composer.seedFiles}
          sections={sections}
          sectionId={composer.sectionId}
          boardSlug={slug}
          boardId={board.id}
          customFields={board.settings.customFields}
          mentionNames={authorNames}
          aiCoachEnabled={isOwner && board.settings.aiCoachEnabled !== false}
          isOwner={isOwner}
          onClose={() => setComposer({ open: false })}
          onSave={async (payload) => {
            const name = await authorNameForGuestCreate(payload.authorName);
            if (!name) return false;
            const scheduledAt = payload.scheduledAt || undefined;
            const base = { ...(composer.edit?.position || composer.position || {}) };
            const position = scheduledAt
              ? { ...base, scheduledAt }
              : Object.fromEntries(Object.entries(base).filter(([k]) => k !== "scheduledAt"));
            if (composer.edit) {
              const { post } = await api.updatePost(composer.edit.id, {
                title: payload.title,
                body: payload.body,
                color: payload.color,
                sectionId: payload.sectionId,
                attachments: payload.attachments,
                fields: payload.fields ?? {},
                status: payload.status,
                authorName: name,
                position,
              });
              if (payload.status === "draft") {
                setComposer((c) => ({ ...c, edit: post, sectionId: post.sectionId }));
                return post;
              }
            } else {
              const { post } = await api.createPost(slug, {
                title: payload.title,
                body: payload.body,
                color: payload.color,
                sectionId:
                  snapshot.breakoutSectionId ||
                  payload.sectionId ||
                  composer.sectionId,
                attachments: payload.attachments,
                fields: payload.fields ?? {},
                authorName: name,
                position,
                status: payload.status,
              });
              if (payload.status === "draft") {
                setSnapshot((prev) => {
                  if (!prev || prev.posts.some((p) => p.id === post.id)) return prev;
                  return { ...prev, posts: [post, ...prev.posts] };
                });
                setComposer({ open: true, edit: post, sectionId: post.sectionId });
                return post;
              }
            }
            setComposer({ open: false });
            if (!snapshot.isOwner && snapshot.shareMode === "submit") setSubmitAck(true);
          }}
        />
      ) : null}

      {showShare ? (
        <ShareModal
          board={board}
          sections={sections}
          posts={snapshot.posts}
          isOwner={isOwner}
          onClose={() => setShowShare(false)}
          onOpenPrint={openPrint}
          onExportCsv={isOwner ? () => downloadBoardCsv(snapshot) : undefined}
          onExportJson={isOwner ? () => downloadBoardJson(snapshot) : undefined}
          onBoardUpdated={(next) =>
            setSnapshot((prev) => (prev ? { ...prev, board: next } : prev))
          }
          onOpenSubmission={isOwner ? () => setShowSubmission(true) : undefined}
        />
      ) : null}

      {showAiClassroom && isOwner ? (
        <AiClassroomModal
          key={board.id}
          boardId={board.id}
          boardTitle={board.title}
          boardSlug={board.slug}
          sections={sections}
          postCount={snapshot.posts.filter((p) => p.status === "published").length}
          onSpotlightPost={(postId) => {
            void setSpotlight(postId);
          }}
          onClose={() => setShowAiClassroom(false)}
        />
      ) : null}

      {showSubmission && isOwner ? (
        <SubmissionCheckModal
          key={board.id}
          boardId={board.id}
          boardTitle={board.title}
          posts={snapshot.posts}
          onClose={() => setShowSubmission(false)}
        />
      ) : null}

      {showSettings && isOwner ? (
        <BoardSettingsModal
          board={board}
          formats={BOARD_FORMATS}
          contentPacks={
            snapshot.posts.length === 0
              ? contentPacksForFormat(board.format).map((p) => ({
                  id: p.id,
                  label: p.label,
                  hint: p.hint,
                }))
              : []
          }
          onApplyContentPack={
            snapshot.posts.length === 0
              ? async (packId) => {
                  const pack = contentPackById(packId);
                  if (!pack) throw new Error("알 수 없는 템플릿입니다");
                  if (snapshot.posts.length > 0) {
                    throw new Error("포스트가 있는 보드에는 적용할 수 없습니다");
                  }
                  let sections = [...snapshot.sections].sort(
                    (a, b) => a.position - b.position,
                  );
                  for (let i = 0; i < pack.sections.length; i++) {
                    const title = pack.sections[i];
                    const existing = sections[i];
                    if (existing) {
                      if (existing.title !== title) {
                        const { section } = await api.updateSection(existing.id, { title });
                        sections[i] = section;
                      }
                    } else {
                      const { section } = await api.createSection(board.id, title);
                      sections = [...sections, section];
                    }
                  }
                  for (const seed of pack.posts) {
                    const sectionId =
                      seed.sectionIndex >= 0
                        ? (sections[seed.sectionIndex]?.id ?? null)
                        : null;
                    await api.createPost(slug, {
                      title: seed.title,
                      body: seed.body,
                      sectionId,
                    });
                  }
                  await load();
                }
              : undefined
          }
          onClose={() => setShowSettings(false)}
          onSave={async (patch) => {
            await api.updateBoard(board.id, patch);
            setShowSettings(false);
            if (typeof patch.slug === "string" && patch.slug && patch.slug !== board.slug) {
              location.href = `/b/${encodeURIComponent(patch.slug)}`;
            } else {
              await load();
            }
          }}
        />
      ) : null}
    </div>
  );
}
