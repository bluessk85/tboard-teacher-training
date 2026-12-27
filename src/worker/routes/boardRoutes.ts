import { Hono } from "hono";
import type { Attachment, PollView, Post, PostPosition, RealtimeEvent } from "@shared/types";
import { POLL_ATTACHMENT_TYPE } from "@shared/types";
import { boardToRss } from "@shared/exportBoard";
import { validatePostFields } from "@shared/customFields";
import { buildPollView, extractPollDefinition } from "@shared/poll";
import { BoardRepo } from "../db/repo";
import { isOwner, markGuestUnlocked } from "../lib/auth";
import { verifyPassword } from "@shared/utils";
import type { AppEnv } from "../types";
import { broadcastToBoard } from "../do/BoardDO";
import {
  getReactionsMode,
  guestCanReact,
  isBlankAuthorName,
  isBoardFrozen,
  isEditShareEnabled,
  isReactionEmojiAllowed,
  isRequireDisplayName,
  isViewShareEnabled,
  resolveGuestCanComment,
  resolveGuestCanWrite,
} from "@shared/boardAccess";
import {
  boardSettingsFromRow,
  getBreakoutSectionId,
  getShareMode,
  parseShareMode,
  setBreakoutSectionId,
  setShareMode,
} from "../lib/share";
import { canManagePostRow } from "../lib/postPerms";
import {
  asGuestRole,
  assertBoardCommentable,
  assertBoardGuestInteractive,
  assertBoardReadable,
  assertBoardWritable,
  boardAccessFromRow,
  reactionsDisabledResponse,
  sanitizeAttachments,
} from "./boardGate";

export const boardRoutes = new Hono<AppEnv>();

function stripCorrectOptionId(attachments: Attachment[]): Attachment[] {
  let changed = false;
  const next = attachments.map((attachment) => {
    if (attachment.type !== POLL_ATTACHMENT_TYPE || !attachment.poll?.correctOptionId) {
      return attachment;
    }
    changed = true;
    const poll = { ...attachment.poll };
    delete poll.correctOptionId;
    return { ...attachment, poll };
  });
  return changed ? next : attachments;
}

/** Non-owner JSON keeps the quiz key only when this viewer's poll view shows results. */
function redactQuizKey(post: Post): Post {
  if (post.poll?.showResults === true) return post;
  const attachments = stripCorrectOptionId(post.attachments);
  if (attachments === post.attachments) return post;
  return { ...post, attachments };
}

/** Snapshot posts for a guest: `mine` from this viewer, no author key. */
function guestSnapshotPost(post: Post, viewerKey: string): Post {
  const shown = redactQuizKey(post);
  const mine = Boolean(shown.authorKey) && shown.authorKey === viewerKey;
  const next: Post = { ...shown, mine };
  delete next.authorKey;
  return next;
}

function classSeesPollBroadcast(poll: {
  closed?: boolean;
  resultVisibility?: string;
  resultsVisible?: boolean;
}): boolean {
  return (
    poll.closed === true ||
    (poll.resultVisibility === "author_reveal" && poll.resultsVisible === true)
  );
}

function pollBroadcast(
  postId: string,
  poll: PollView,
  tallies: Record<string, number>,
  voterCount: number,
  sectionId: string | null,
  postAuthorKey: string | null,
): RealtimeEvent {
  const see = classSeesPollBroadcast(poll);
  return {
    type: "poll.updated",
    postId,
    resultsVisible: poll.resultsVisible,
    resultVisibility: poll.resultVisibility,
    closed: poll.closed,
    sectionId,
    postAuthorKey,
    ...(see ? { tallies, voterCount } : {}),
  };
}

boardRoutes.get("/boards/:slug/feed", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.text("not found", 404);
  const access = await assertBoardReadable(c, row);
  if (access instanceof Response) return access;
  const snapshot = await repo.getSnapshot(row.id, {
    isOwner: false,
    authorKey: "",
    canWrite: false,
    canComment: false,
    frozen: true,
  });
  if (!snapshot) return c.text("not found", 404);
  const link = new URL(`/b/${encodeURIComponent(row.slug)}`, c.req.url).href;
  const xml = boardToRss({ title: snapshot.board.title, link, posts: snapshot.posts });
  return c.text(xml, 200, { "content-type": "application/rss+xml; charset=utf-8" });
});

boardRoutes.get("/boards/:slug", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Board not found" }, 404);

  const settings = boardSettingsFromRow(row.settings_json);
  const owner = await isOwner(c);
  const queryShare = parseShareMode(c.req.query("share"));
  if (queryShare) {
    if (queryShare === "view" && !isViewShareEnabled(settings) && !owner) {
      return c.json({ error: "보기 공유가 꺼져 있습니다.", code: "share_disabled" }, 403);
    }
    if (
      (queryShare === "edit" || queryShare === "submit") &&
      !isEditShareEnabled(settings, asGuestRole(row.guest_role)) &&
      !owner
    ) {
      return c.json({ error: "편집 공유가 꺼져 있습니다.", code: "share_disabled" }, 403);
    }
  }

  const access = await assertBoardReadable(c, row, {
    passwordDenied: "rich",
    // Same-request Set-Cookie is invisible to getCookie; prefer the query.
    shareMode: queryShare || getShareMode(c, row.id),
  });
  if (access instanceof Response) return access;
  // Do not reveal board ids in cookie names on a denied password response.
  if (queryShare) setShareMode(c, row.id, queryShare);

  const sectionQuery = c.req.query("section");
  // Cookie from an earlier response. Set-Cookie on this response is not readable yet.
  let breakoutSectionId: string | null = access.owner ? null : getBreakoutSectionId(c, row.id);
  if (!access.owner && !breakoutSectionId && sectionQuery && sectionQuery !== "clear") {
    const sections = await repo.listSections(row.id);
    if (!sections.some((s) => s.id === sectionQuery)) {
      return c.json({ error: "섹션을 찾을 수 없습니다.", code: "section_not_found" }, 404);
    }
    setBreakoutSectionId(c, row.id, sectionQuery);
    breakoutSectionId = sectionQuery;
  }

  const shareMode = queryShare || access.shareMode;
  const accessRow = boardAccessFromRow(row);
  const accessOpts = {
    isOwner: access.owner,
    visibility: accessRow.visibility,
    guestRole: accessRow.guest_role,
    settings,
    shareMode,
  };
  const canWrite = resolveGuestCanWrite(accessOpts);
  const canComment = resolveGuestCanComment(accessOpts);
  const frozen = isBoardFrozen(settings);
  const authorKey = c.get("authorKey");
  const published: Post[] = [];
  let snapshot = await repo.getSnapshot(row.id, {
    isOwner: access.owner,
    authorKey,
    canWrite,
    canComment,
    frozen,
    published,
  });
  if (!snapshot) return c.json({ error: "Board not found" }, 404);

  // Blind submit: guests only see their own posts (Padlet submission-request pattern).
  if (!access.owner && shareMode === "submit") {
    snapshot = {
      ...snapshot,
      posts: snapshot.posts.filter((p) => p.authorKey === authorKey),
    };
  }
  // Breakout: one section only. A cookie already set cannot be switched or cleared here.
  if (!access.owner && breakoutSectionId) {
    const posts = snapshot.posts.filter((p) => p.sectionId === breakoutSectionId);
    const visible = new Set(posts.map((p) => p.id));
    snapshot = {
      ...snapshot,
      sections: snapshot.sections.filter((s) => s.id === breakoutSectionId),
      posts,
      connections: snapshot.connections.filter(
        (connection) => visible.has(connection.fromPostId) && visible.has(connection.toPostId),
      ),
      breakoutSectionId,
    };
  } else {
    snapshot = { ...snapshot, breakoutSectionId: null };
  }

  for (const post of published) {
    await broadcastToBoard(c.env, row.id, { type: "post.updated", post });
  }

  if (!access.owner) {
    snapshot = {
      ...snapshot,
      posts: snapshot.posts.map((post) => guestSnapshotPost(post, authorKey)),
    };
  }

  return c.json({ ...snapshot, shareMode });
});

boardRoutes.post("/boards/:slug/unlock", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404);
  if (row.visibility !== "password") {
    return c.json(
      { error: "이 보드는 비밀번호 잠금을 사용하지 않습니다.", code: "password_not_enabled" },
      400,
    );
  }
  if (!row.guest_password_hash) {
    return c.json(
      {
        error: "보드 비밀번호가 아직 설정되지 않았습니다. 소유자에게 문의하세요.",
        code: "password_not_configured",
      },
      409,
    );
  }
  const body = await c.req.json<{ password?: string }>().catch(() => ({ password: "" }));
  const ok = await verifyPassword(body.password || "", row.guest_password_hash);
  if (!ok) return c.json({ error: "비밀번호가 올바르지 않습니다." }, 401);
  await markGuestUnlocked(c, row.id, row.guest_password_hash);
  return c.json({ ok: true });
});

boardRoutes.post("/boards/:slug/posts", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, row);
  if (access instanceof Response) return access;
  const { owner } = access;

  const body = await c.req.json<{
    title?: string;
    body?: string;
    color?: string;
    authorName?: string;
    sectionId?: string | null;
    attachments?: { key: string; name: string; type: string; size: number }[];
    position?: PostPosition;
    status?: "published" | "pending" | "draft";
    fields?: Record<string, string | number | null>;
  }>();

  const settings = boardSettingsFromRow(row.settings_json);
  const scheduledAt = body.position?.scheduledAt;
  const wantDraft =
    body.status === "draft" ||
    (typeof scheduledAt === "string" && Date.parse(scheduledAt) > Date.now());
  const status = wantDraft
    ? "draft"
    : !owner && (row.guest_role === "moderator" || settings.requireApproval)
      ? "pending"
      : "published";

  const fieldsResult = validatePostFields(settings.customFields, body.fields ?? {});
  if (!fieldsResult.ok) {
    return c.json({ error: fieldsResult.error, code: "invalid_fields" }, 400);
  }
  const authorName = (body.authorName || "익명").slice(0, 64);
  if (!owner && isRequireDisplayName(settings) && isBlankAuthorName(authorName)) {
    return c.json({ error: "이름을 입력하세요.", code: "name_required" }, 400);
  }

  let sectionId = body.sectionId;
  if (!owner) {
    const breakout = getBreakoutSectionId(c, row.id);
    if (breakout) sectionId = breakout;
  }

  const post = await repo.createPost({
    boardId: row.id,
    sectionId,
    authorName,
    authorKey: c.get("authorKey"),
    title: body.title,
    body: body.body,
    color: body.color,
    attachments: sanitizeAttachments(body.attachments),
    position: body.position,
    status,
    fields: fieldsResult.fields,
  });
  post.comments = [];
  post.reactions = [];
  const pollDef = extractPollDefinition(post.attachments);
  if (pollDef) {
    post.poll = buildPollView({
      def: pollDef,
      votes: [],
      viewerAuthorKey: c.get("authorKey"),
      postAuthorKey: post.authorKey,
      isOwner: owner,
    });
  }
  await broadcastToBoard(c.env, row.id, { type: "post.created", post });
  return c.json({ post: owner ? post : redactQuizKey(post) }, 201);
});

boardRoutes.patch("/posts/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getPost(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, board);
  if (access instanceof Response) return access;
  const { owner } = access;
  const authorKey = c.get("authorKey");
  if (
    !canManagePostRow({
      isOwner: owner,
      viewerAuthorKey: authorKey,
      postAuthorKey: existing.author_key,
    })
  ) {
    return c.json({ error: "Only the author can edit this post", code: "not_author" }, 403);
  }

  const body = await c.req.json<{
    title?: string;
    body?: string;
    color?: string;
    authorName?: string;
    sectionId?: string | null;
    attachments?: { key: string; name: string; type: string; size: number }[];
    position?: PostPosition;
    status?: "published" | "pending" | "draft";
    fields?: Record<string, string | number | null>;
  }>();

  let fields: Record<string, string | number | null> | undefined;
  if (body.fields !== undefined) {
    const settings = boardSettingsFromRow(board.settings_json);
    const fieldsResult = validatePostFields(settings.customFields, body.fields);
    if (!fieldsResult.ok) {
      return c.json({ error: fieldsResult.error, code: "invalid_fields" }, 400);
    }
    fields = fieldsResult.fields;
  }

  let sectionId = body.sectionId;
  if (!owner) {
    const breakout = getBreakoutSectionId(c, existing.board_id);
    if (breakout) sectionId = breakout;
  }

  const post = await repo.updatePost(c.req.param("id"), {
    title: body.title,
    body: body.body,
    color: body.color,
    authorName: body.authorName,
    sectionId,
    attachments: sanitizeAttachments(body.attachments),
    position: body.position,
    status: (() => {
      if (body.status === "draft") return "draft";
      if (body.status === "published") {
        if (!owner && (board.guest_role === "moderator" || boardSettingsFromRow(board.settings_json).requireApproval)) {
          return "pending";
        }
        return "published";
      }
      return owner ? body.status : undefined;
    })(),
    fields,
  });
  if (post) {
    const def = extractPollDefinition(post.attachments);
    if (def) {
      const votes = await repo.listPollVotes([post.id]);
      post.poll = buildPollView({
        def,
        votes: votes.map((r) => ({
          authorKey: r.author_key,
          optionIds: JSON.parse(r.option_ids_json || "[]") as string[],
        })),
        viewerAuthorKey: c.get("authorKey"),
        postAuthorKey: post.authorKey,
        isOwner: owner,
      });
    }
  }
  await broadcastToBoard(c.env, existing.board_id, { type: "post.updated", post: post! });
  return c.json({ post: post && !owner ? redactQuizKey(post) : post });
});

boardRoutes.delete("/posts/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getPost(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, board);
  if (access instanceof Response) return access;
  const { owner } = access;
  if (
    !canManagePostRow({
      isOwner: owner,
      viewerAuthorKey: c.get("authorKey"),
      postAuthorKey: existing.author_key,
    })
  ) {
    return c.json({ error: "Only the author can delete this post", code: "not_author" }, 403);
  }
  await repo.deletePost(c.req.param("id"));
  await broadcastToBoard(c.env, existing.board_id, {
    type: "post.deleted",
    postId: c.req.param("id"),
    sectionId: existing.section_id,
    authorKey: existing.author_key ?? null,
  });
  return c.json({ ok: true });
});

boardRoutes.post("/posts/:id/comments", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getPost(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardCommentable(c, board);
  if (access instanceof Response) return access;
  const body = await c.req.json<{ body?: string; authorName?: string }>();
  const text = (body.body || "").trim();
  if (!text) return c.json({ error: "Empty comment" }, 400);
  const settings = boardSettingsFromRow(board.settings_json);
  const authorName = (body.authorName || "익명").slice(0, 64);
  if (!access.owner && isRequireDisplayName(settings) && isBlankAuthorName(authorName)) {
    return c.json({ error: "이름을 입력하세요.", code: "name_required" }, 400);
  }
  const comment = await repo.createComment(
    c.req.param("id"),
    authorName,
    text.slice(0, 2000),
  );
  await broadcastToBoard(c.env, existing.board_id, {
    type: "comment.created",
    comment,
    sectionId: existing.section_id,
    postAuthorKey: existing.author_key ?? null,
  });
  return c.json({ comment }, 201);
});

boardRoutes.delete("/comments/:id", async (c) => {
  const owner = await isOwner(c);
  if (!owner) return c.json({ error: "Unauthorized" }, 401);
  const repo = new BoardRepo(c.env.DB);
  const result = await repo.deleteComment(c.req.param("id"));
  if (!result) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, result.boardId, {
    type: "comment.deleted",
    commentId: c.req.param("id"),
    postId: result.postId,
    sectionId: result.sectionId,
    postAuthorKey: result.postAuthorKey,
  });
  return c.json({ ok: true });
});

boardRoutes.post("/posts/:id/reactions", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getPost(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  // Freeze gate (owner bypass); poll vote uses the same assert without reactionsMode.
  const access = await assertBoardGuestInteractive(c, board);
  if (access instanceof Response) return access;
  const settings = boardSettingsFromRow(board.settings_json);
  if (!guestCanReact({ isOwner: access.owner, settings })) {
    return reactionsDisabledResponse(c);
  }
  const body = await c.req.json<{ emoji?: string }>();
  const emoji = (body.emoji || "❤️").slice(0, 8);
  const mode = getReactionsMode(settings);
  if (!isReactionEmojiAllowed(mode, emoji)) {
    return c.json(
      { error: "이 보드에서 허용되지 않는 반응입니다.", code: "reaction_emoji_not_allowed" },
      400,
    );
  }
  const reactions = await repo.toggleReaction(c.req.param("id"), emoji, c.get("authorKey"));
  await broadcastToBoard(c.env, existing.board_id, {
    type: "reaction.updated",
    postId: c.req.param("id"),
    emoji,
    count: reactions.find((row) => row.emoji === emoji)?.count ?? 0,
    reactions: reactions.map((row) => ({ emoji: row.emoji, count: row.count })),
    sectionId: existing.section_id,
    postAuthorKey: existing.author_key ?? null,
  });
  return c.json({ reactions });
});

boardRoutes.post("/posts/:id/poll/vote", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getPost(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardGuestInteractive(c, board);
  if (access instanceof Response) return access;
  const body = await c.req.json<{ optionIds?: string[] }>();
  const optionIds = Array.isArray(body.optionIds) ? body.optionIds : [];
  try {
    const result = await repo.upsertPollVote(
      c.req.param("id"),
      c.get("authorKey"),
      optionIds,
      access.owner,
    );
    await broadcastToBoard(
      c.env,
      existing.board_id,
      pollBroadcast(
        c.req.param("id"),
        result.poll,
        result.tallies,
        result.voterCount,
        existing.section_id,
        existing.author_key ?? null,
      ),
    );
    return c.json({ poll: result.poll });
  } catch (err) {
    const message = err instanceof Error ? err.message : "vote failed";
    if (message === "NO_POLL") return c.json({ error: "이 포스트에 투표가 없습니다" }, 400);
    if (message === "POLL_CLOSED") {
      return c.json({ error: "마감된 투표입니다", code: "poll_closed" }, 400);
    }
    return c.json({ error: message }, 400);
  }
});

boardRoutes.post("/posts/:id/poll/reveal", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getPost(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardReadable(c, board);
  if (access instanceof Response) return access;
  const viewerAuthorKey = c.get("authorKey");
  // Cookie author_key is per-browser; board owner (login session) can always reveal.
  const isPostAuthor = Boolean(existing.author_key) && existing.author_key === viewerAuthorKey;
  if (!access.owner && !isPostAuthor) {
    return c.json(
      {
        error: "작성자 또는 보드 소유자만 결과를 공개할 수 있습니다",
        code: "not_author",
      },
      403,
    );
  }
  try {
    const result = await repo.revealPollResults(
      c.req.param("id"),
      viewerAuthorKey,
      access.owner,
    );
    if (!result) return c.json({ error: "Not found" }, 404);
    await broadcastToBoard(
      c.env,
      existing.board_id,
      pollBroadcast(
        c.req.param("id"),
        result.poll,
        result.tallies,
        result.voterCount,
        existing.section_id,
        existing.author_key ?? null,
      ),
    );
    return c.json({ poll: result.poll });
  } catch (err) {
    const message = err instanceof Error ? err.message : "reveal failed";
    if (message === "NO_POLL") return c.json({ error: "이 포스트에 투표가 없습니다" }, 400);
    if (message === "REVEAL_NOT_REQUIRED") {
      return c.json({ error: "이미 투표 후 결과가 공개되는 투표입니다" }, 400);
    }
    return c.json({ error: message }, 400);
  }
});

boardRoutes.post("/posts/:id/poll/close", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getPost(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardGuestInteractive(c, board);
  if (access instanceof Response) return access;
  const viewerAuthorKey = c.get("authorKey");
  if (
    !canManagePostRow({
      isOwner: access.owner,
      viewerAuthorKey,
      postAuthorKey: existing.author_key,
    })
  ) {
    return c.json({ error: "Only the author can close this poll", code: "not_author" }, 403);
  }
  try {
    const result = await repo.closePoll(c.req.param("id"), viewerAuthorKey, access.owner);
    if (!result) return c.json({ error: "Not found" }, 404);
    await broadcastToBoard(
      c.env,
      existing.board_id,
      pollBroadcast(
        c.req.param("id"),
        result.poll,
        result.tallies,
        result.voterCount,
        existing.section_id,
        existing.author_key ?? null,
      ),
    );
    return c.json({ poll: result.poll });
  } catch (err) {
    const message = err instanceof Error ? err.message : "close failed";
    if (message === "NO_POLL") return c.json({ error: "이 포스트에 투표가 없습니다" }, 400);
    if (message === "NOT_AUTHOR") {
      return c.json({ error: "Only the author can close this poll", code: "not_author" }, 403);
    }
    return c.json({ error: message }, 400);
  }
});

boardRoutes.post("/boards/:slug/connections", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, row);
  if (access instanceof Response) return access;
  const body = await c.req.json<{ fromPostId?: string; toPostId?: string }>();
  if (!body.fromPostId || !body.toPostId) return c.json({ error: "Missing posts" }, 400);
  const connection = await repo.createConnection(row.id, body.fromPostId, body.toPostId);
  await broadcastToBoard(c.env, row.id, { type: "connection.created", connection });
  return c.json({ connection }, 201);
});

boardRoutes.delete("/connections/:id", async (c) => {
  const repo = new BoardRepo(c.env.DB);
  const existing = await repo.getConnection(c.req.param("id"));
  if (!existing) return c.json({ error: "Not found" }, 404);
  const board = await repo.getBoardById(existing.board_id);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardWritable(c, board);
  if (access instanceof Response) return access;
  const boardId = await repo.deleteConnection(existing.id);
  if (!boardId) return c.json({ error: "Not found" }, 404);
  await broadcastToBoard(c.env, boardId, {
    type: "connection.deleted",
    connectionId: existing.id,
  });
  return c.json({ ok: true });
});

// WebSocket upgrade proxied to DO (board-scoped; uses shared guest gate)
boardRoutes.get("/boards/:slug/ws", async (c) => {
  const upgrade = c.req.header("Upgrade");
  if (upgrade !== "websocket") return c.text("Expected WebSocket", 426);
  const repo = new BoardRepo(c.env.DB);
  const row = await repo.getBoardBySlug(c.req.param("slug"));
  if (!row) return c.json({ error: "Not found" }, 404);
  const settings = boardSettingsFromRow(row.settings_json);
  const owner = await isOwner(c);
  const queryShare = parseShareMode(c.req.query("share"));
  if (queryShare) {
    if (queryShare === "view" && !isViewShareEnabled(settings) && !owner) {
      return c.json({ error: "보기 공유가 꺼져 있습니다.", code: "share_disabled" }, 403);
    }
    if (
      (queryShare === "edit" || queryShare === "submit") &&
      !isEditShareEnabled(settings, asGuestRole(row.guest_role)) &&
      !owner
    ) {
      return c.json({ error: "편집 공유가 꺼져 있습니다.", code: "share_disabled" }, 403);
    }
  }
  const access = await assertBoardReadable(c, row, {
    shareMode: queryShare || getShareMode(c, row.id),
  });
  if (access instanceof Response) return access;
  if (queryShare) setShareMode(c, row.id, queryShare);
  const id = c.env.BOARD_DO.idFromName(row.id);
  const stub = c.env.BOARD_DO.get(id);
  const url = new URL(c.req.url);
  url.searchParams.set("boardId", row.id);
  url.searchParams.set("owner", access.owner ? "1" : "0");
  url.searchParams.set("authorKey", c.get("authorKey"));
  const shareMode = queryShare || access.shareMode;
  if (!access.owner && shareMode) url.searchParams.set("shareMode", shareMode);
  if (!access.owner) {
    const breakout = getBreakoutSectionId(c, row.id);
    if (breakout) url.searchParams.set("breakoutSectionId", breakout);
  }
  return stub.fetch(new Request(url.toString(), c.req.raw));
});
