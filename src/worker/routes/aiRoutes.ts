import { Hono, type Context } from "hono";
import { slugify } from "@shared/utils";
import type { AiBoardDesign, AiFeedbackTone, AiStatusResponse } from "@shared/aiTypes";
import { BoardRepo } from "../db/repo";
import { isOwner, requireOwner } from "../lib/auth";
import {
  BoardAiError,
  generateBoardAnswer,
  generateBulkFeedbackDrafts,
  FEEDBACK_BATCH_SIZE,
  generateClassroomRadar,
  generateLessonDesign,
  generateStudentHint,
  primaryAiModel,
} from "../lib/ai";
import { AiBoardInputTooLarge } from "../lib/boardAiContent";
import { consumeAuthAttempt, requestClientKey } from "../lib/rateLimit";
import { boardSettingsFromRow } from "../lib/share";
import { broadcastToBoard } from "../do/BoardDO";
import type { AppEnv } from "../types";
import { assertBoardCommentable } from "./boardGate";

export const aiRoutes = new Hono<AppEnv>();

function boardAiFailure(c: Context<AppEnv>, { code }: BoardAiError) {
  switch (code) {
    case "ai_quota_exhausted":
      return c.json({ code, error: "오늘의 Cloudflare AI 무료 사용량을 모두 썼어요. 한국 시간 오전 9시 이후에 다시 요청해 주세요." }, 429);
    case "ai_paid_plan_required":
      return c.json({ code, error: "이 AI 모델은 유료 Workers 요금제가 필요해요. 요금제를 변경하지 않고 요청을 중단했습니다." }, 403);
    case "ai_input_too_large":
      return c.json({ code, error: "AI가 읽을 범위가 너무 커요. 글 또는 섹션을 좁혀 주세요." }, 413);
    case "ai_timeout":
      return c.json({ code, error: "AI 분석 시간이 초과됐어요. 다시 요청하거나 읽을 범위를 좁혀 보세요." }, 504);
    case "ai_busy":
      return c.json({ code, error: "지금 Cloudflare AI 요청이 몰렸어요. 잠시 뒤 다시 요청해 주세요." }, 503);
    case "ai_invalid_response":
      return c.json({ code, error: "AI 답변을 읽을 수 없는 형식으로 받았어요. 다시 요청해 주세요." }, 502);
    default:
      return c.json({ code, error: "Cloudflare AI에 연결하지 못했어요. 잠시 뒤 다시 요청해 주세요." }, 502);
  }
}

aiRoutes.get("/ai/status", async (c) => {
  const owner = await isOwner(c);
  const available = owner && Boolean(c.env.AI);
  const payload: AiStatusResponse = {
    available,
    provider: available ? "workers-ai" : "none",
    model: available ? primaryAiModel(c.env) : "",
  };
  return c.json(payload);
});

/** Owner-only Socratic AI hint inside composer (TBoard password login required). */
aiRoutes.post("/boards/:slug/ai/hint", requireOwner, async (c) => {
  if (!c.env.AI) {
    return c.json({ error: "AI 기능이 아직 연결되지 않았습니다.", code: "ai_unavailable" }, 503);
  }
  const slug = c.req.param("slug") || "";
  if (!slug) return c.json({ error: "Not found" }, 404);
  const repo = new BoardRepo(c.env.DB);
  const board = await repo.getBoardBySlug(slug);
  if (!board) return c.json({ error: "Not found" }, 404);

  const settings = boardSettingsFromRow(board.settings_json);
  if (settings.aiCoachEnabled === false) {
    return c.json(
      { error: "이 보드에서는 AI 힌트 코치가 꺼져 있습니다.", code: "ai_coach_disabled" },
      403,
    );
  }

  const rlKey = `ai-hint:${requestClientKey(c.req.raw)}:${board.id}`;
  const rl = await consumeAuthAttempt(c.env, rlKey);
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfter));
    return c.json(
      { error: "힌트 요청이 너무 잦습니다. 잠시 후 다시 시도해 주세요.", code: "rate_limited" },
      429,
    );
  }

  const body = await c.req
    .json<{ title?: string; body?: string }>()
    .catch(() => ({}) as { title?: string; body?: string });
  const draftTitle = typeof body.title === "string" ? body.title.trim() : "";
  const draftBody = typeof body.body === "string" ? body.body.trim() : "";
  if (!draftTitle && !draftBody) {
    return c.json(
      { error: "제목이나 내용을 한 줄 이상 먼저 적어 주세요.", code: "draft_required" },
      400,
    );
  }

  try {
    const { hint, model } = await generateStudentHint(c.env, {
      boardTitle: board.title,
      boardDescription: board.description,
      draftTitle,
      draftBody,
    });
    return c.json({ hint, model });
  } catch (err) {
    if (err instanceof BoardAiError) return boardAiFailure(c, err);
    if (err instanceof AiBoardInputTooLarge) return boardAiFailure(c, new BoardAiError("ai_input_too_large"));
    return boardAiFailure(c, new BoardAiError("ai_provider_failed"));
  }
});

/** Owner-only AI lesson designer (preview or create board immediately). */
aiRoutes.post("/admin/ai/design-board", requireOwner, async (c) => {
  if (!c.env.AI) {
    return c.json({ error: "AI 기능이 아직 연결되지 않았습니다.", code: "ai_unavailable" }, 503);
  }
  const body = await c.req
    .json<{ prompt?: string; createNow?: boolean; design?: AiBoardDesign }>()
    .catch(() => ({}) as { prompt?: string; createNow?: boolean; design?: AiBoardDesign });

  let design: AiBoardDesign;
  let model = primaryAiModel(c.env);

  if (body.design && body.createNow) {
    design = body.design;
  } else {
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) {
      return c.json({ error: "수업 주제나 활동 내용을 입력해 주세요.", code: "prompt_required" }, 400);
    }
    try {
      const out = await generateLessonDesign(c.env, prompt);
      design = out.design;
      model = out.model;
    } catch (err) {
      if (err instanceof BoardAiError) return boardAiFailure(c, err);
      if (err instanceof AiBoardInputTooLarge) return boardAiFailure(c, new BoardAiError("ai_input_too_large"));
      return boardAiFailure(c, new BoardAiError("ai_provider_failed"));
    }
  }

  if (!body.createNow) {
    return c.json({ design, model });
  }

  const repo = new BoardRepo(c.env.DB);
  let slug = slugify(design.title);
  if (await repo.getBoardBySlug(slug)) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const created = await repo.createBoard({
    title: design.title,
    description: design.description,
    format: design.format,
    visibility: "public",
    guestRole: "writer",
    slug,
  });

  const sectionsEnabled =
    design.sections.length > 0 || design.format === "columns" || design.format === "rows";
  const updated = await repo.updateBoard(created.id, {
    wallpaper: design.wallpaper,
    settings: {
      ...created.settings,
      sectionsEnabled,
      requireDisplayName: true,
      requireAuthorName: true,
      aiCoachEnabled: design.aiCoachEnabled !== false,
    },
  });

  let firstSectionId: string | null = null;
  for (let i = 0; i < design.sections.length; i++) {
    const sec = await repo.createSection(created.id, design.sections[i]!, i);
    if (i === 0) firstSectionId = sec.id;
  }

  const rubricBlock =
    design.rubric.length > 0
      ? `\n\n[평가 기준]\n${design.rubric.map((r, i) => `${i + 1}. ${r}`).join("\n")}`
      : "";
  await repo.createPost({
    boardId: created.id,
    sectionId: firstSectionId,
    authorName: "선생님",
    title: design.guidePost.title || "활동 안내",
    body: `${design.guidePost.body}${rubricBlock}`,
    color: "yellow",
    position: { order: 0 },
  });

  return c.json({ board: updated ?? created, design, model }, 201);
});

/** Read the current board only; never publish posts, comments or settings. */
aiRoutes.post("/admin/boards/:id/ai/ask", requireOwner, async (c) => {
  if (!c.env.AI) {
    return c.json({ error: "AI 기능이 아직 연결되지 않았습니다.", code: "ai_unavailable" }, 503);
  }
  const body = await c.req.json<{ prompt?: unknown; sectionId?: unknown } | null>().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 800) {
    return c.json({ error: "보드에 요청할 내용을 1~800자로 입력해 주세요.", code: "invalid_prompt" }, 400);
  }
  const boardId = c.req.param("id") || "";
  if (!boardId) return c.json({ error: "보드를 찾을 수 없습니다." }, 404);
  const sectionId = typeof body?.sectionId === "string" ? body.sectionId : "";
  const repo = new BoardRepo(c.env.DB);
  const board = await repo.getBoardById(boardId);
  if (!board) return c.json({ error: "보드를 찾을 수 없습니다." }, 404);
  const posts = (await repo.listPosts(boardId, false)).filter((post) =>
    post.status === "published" && !post.position?.hidden &&
    (!sectionId || post.sectionId === sectionId),
  );
  if (!posts.length) {
    return c.json({ error: "이 범위에 읽을 수 있는 게시글이 없습니다.", code: "no_posts" }, 400);
  }
  try {
    const comments = await repo.listComments(posts.map((post) => post.id));
    const result = await generateBoardAnswer(c.env, {
      boardTitle: board.title,
      boardDescription: board.description,
      posts,
      comments,
      prompt,
    });
    return c.json(result);
  } catch (err) {
    if (err instanceof AiBoardInputTooLarge) {
      return c.json({ error: "이 범위의 글·댓글·첨부가 한 번에 읽기에는 너무 많아요. 섹션을 골라 다시 요청해 주세요. 일부만 보내지는 않았어요.", code: "board_input_too_large" }, 413);
    }
    if (err instanceof BoardAiError) return boardAiFailure(c, err);
    console.warn("tboard.ai.ask board read failed");
    return c.json({ error: "보드 자료를 읽지 못했어요. 잠시 뒤 다시 요청해 주세요.", code: "board_read_failed" }, 502);
  }
});

/** Owner-only real-time classroom radar (clusters, misconceptions, spotlight picks). */
aiRoutes.post("/admin/boards/:id/ai/radar", requireOwner, async (c) => {
  if (!c.env.AI) {
    return c.json({ error: "AI 기능이 아직 연결되지 않았습니다.", code: "ai_unavailable" }, 503);
  }
  const boardId = c.req.param("id") || "";
  if (!boardId) return c.json({ error: "Not found" }, 404);
  const repo = new BoardRepo(c.env.DB);
  const board = await repo.getBoardById(boardId);
  if (!board) return c.json({ error: "Not found" }, 404);
  const body = await c.req.json<{ sectionId?: unknown; customPrompt?: unknown } | null>().catch(() => null);
  const sectionId = typeof body?.sectionId === "string" ? body.sectionId : "";
  const customPrompt = typeof body?.customPrompt === "string" ? body.customPrompt.trim() : "";

  try {
    const scopePosts = (await repo.listPosts(boardId, false)).filter((post) =>
      post.status === "published" && !post.position?.hidden && (!sectionId || post.sectionId === sectionId),
    );
    const posts = scopePosts.filter((post) => post.title.trim() || post.body.trim());
    if (!posts.length) {
      return c.json({ error: "이 범위에 분석할 글이 없어요.", code: "no_posts" }, 400);
    }
    const { radar, model } = await generateClassroomRadar(c.env, {
      boardTitle: board.title,
      boardDescription: board.description,
      posts,
      customPrompt: customPrompt || undefined,
    });
    return c.json({ radar, model, analyzedCount: posts.length, totalCount: scopePosts.length });
  } catch (err) {
    if (err instanceof AiBoardInputTooLarge) {
      return c.json({ error: "이 범위의 글이 한 번에 분석하기에는 너무 많아요. 섹션을 골라 다시 요청해 주세요. 일부만 보내지는 않았어요.", code: "board_input_too_large" }, 413);
    }
    if (err instanceof BoardAiError) return boardAiFailure(c, err);
    console.warn("tboard.ai.radar board read failed");
    return c.json({ error: "보드 자료를 읽지 못했어요. 잠시 뒤 다시 요청해 주세요.", code: "board_read_failed" }, 502);
  }
});

/** Owner-only bulk feedback comment draft generator. */
aiRoutes.post("/admin/boards/:id/ai/feedback-drafts", requireOwner, async (c) => {
  if (!c.env.AI) {
    return c.json({ error: "AI 기능이 아직 연결되지 않았습니다.", code: "ai_unavailable" }, 503);
  }
  const boardId = c.req.param("id") || "";
  if (!boardId) return c.json({ error: "Not found" }, 404);
  const repo = new BoardRepo(c.env.DB);
  const board = await repo.getBoardById(boardId);
  if (!board) return c.json({ error: "Not found" }, 404);

  const body = await c.req
    .json<{
      sectionId?: string | null;
      tone?: AiFeedbackTone;
      onlyUncommented?: boolean;
      customPrompt?: string;
      postIds?: string[];
      batchProtocol?: number;
    }>()
    .catch(
      () =>
        ({}) as {
          sectionId?: string | null;
          tone?: AiFeedbackTone;
          onlyUncommented?: boolean;
          customPrompt?: string;
          postIds?: string[];
          batchProtocol?: number;
        },
    );
  const sectionId = typeof body.sectionId === "string" && body.sectionId ? body.sectionId : null;
  const tone: AiFeedbackTone =
    body.tone === "coaching" || body.tone === "rubric" ? body.tone : "warm";
  const onlyUncommented = body.onlyUncommented !== false;
  const customPrompt = typeof body.customPrompt === "string" ? body.customPrompt.trim() : "";
  const explicitIds = Array.isArray(body.postIds)
    ? new Set(body.postIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))
    : null;

  try {
    // Read only posts and existing comments needed for this request, not the whole board snapshot.
    let posts = (await repo.listPosts(boardId, false)).filter((p) =>
      p.status === "published" && !p.position?.hidden && (!explicitIds || explicitIds.has(p.id)) &&
      (!sectionId || p.sectionId === sectionId),
    );
    if (onlyUncommented && posts.length) {
      const comments = await repo.listComments(posts.map((p) => p.id));
      const commented = new Set(comments.map((comment) => comment.postId));
      posts = posts.filter((post) => !commented.has(post.id));
    }
    if (!posts.length) {
      if (explicitIds?.size) return c.json({ drafts: [], model: "", analyzedCount: 0, totalCount: 0, remainingPostIds: [], missingPostIds: [] });
      return c.json({ error: "피드백을 생성할 포스트가 없습니다. 게시 상태·범위·댓글 여부를 확인해 주세요.", code: "no_posts" }, 400);
    }
    // Old tabs do not follow remainingPostIds and would report a false completion.
    if (posts.length > FEEDBACK_BATCH_SIZE && body.batchProtocol !== 1) {
      return c.json({ error: "이전 버전의 티보드 화면입니다. 페이지를 새로고침(⌘⇧R 또는 Ctrl+Shift+R)한 뒤 다시 요청해 주세요.", code: "feedback_client_outdated" }, 409);
    }
    // Each HTTP request has a small independent batch. The UI continues remaining IDs, preserving prior drafts.
    const batch = posts.slice(0, FEEDBACK_BATCH_SIZE);
    const { drafts, model } = await generateBulkFeedbackDrafts(c.env, {
      boardTitle: board.title, boardDescription: board.description, tone, posts: batch,
      customPrompt: customPrompt || undefined,
    });
    const generated = new Set(drafts.map((draft) => draft.postId));
    return c.json({ drafts, model, analyzedCount: batch.length, totalCount: posts.length,
      remainingPostIds: posts.slice(batch.length).map((post) => post.id),
      missingPostIds: batch.filter((post) => !generated.has(post.id)).map((post) => post.id),
    });
  } catch (err) {
    if (err instanceof BoardAiError) return boardAiFailure(c, err);
    if (err instanceof AiBoardInputTooLarge) return boardAiFailure(c, new BoardAiError("ai_input_too_large"));
    console.warn("tboard.ai.feedback board read failed");
    return c.json({ error: "보드 자료를 읽지 못했어요. 잠시 뒤 다시 요청해 주세요.", code: "board_read_failed" }, 502);
  }
});

/** Owner-only bulk comment apply after teacher review. */
aiRoutes.post("/admin/boards/:id/ai/feedback-apply", requireOwner, async (c) => {
  const boardId = c.req.param("id") || "";
  if (!boardId) return c.json({ error: "Not found" }, 404);
  const repo = new BoardRepo(c.env.DB);
  const board = await repo.getBoardById(boardId);
  if (!board) return c.json({ error: "Not found" }, 404);
  const access = await assertBoardCommentable(c, board);
  if (access instanceof Response) return access;

  const body = await c.req
    .json<{
      authorName?: string;
      items?: { postId: string; comment: string }[];
    }>()
    .catch(
      () =>
        ({}) as {
          authorName?: string;
          items?: { postId: string; comment: string }[];
        },
    );
  const authorName = (body.authorName || "선생님").trim().slice(0, 64) || "선생님";
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length > 40) return c.json({ error: "한 요청의 댓글 등록 한도를 초과했어요. 화면을 새로고침하여 다시 시도해 주세요.", code: "batch_too_large" }, 400);
  if (items.length === 0) {
    return c.json({ error: "적용할 피드백이 없습니다." }, 400);
  }

  const createdComments = [];
  for (const item of items) {
    const postId = typeof item.postId === "string" ? item.postId : "";
    const text = typeof item.comment === "string" ? item.comment.trim() : "";
    if (!postId || !text) continue;
    const post = await repo.getPost(postId);
    if (!post || post.board_id !== boardId || post.status !== "published") continue;
    const comment = await repo.createComment(postId, authorName, text.slice(0, 2000));
    await broadcastToBoard(c.env, boardId, {
      type: "comment.created",
      comment,
      sectionId: post.section_id,
      postAuthorKey: post.author_key ?? null,
    });
    createdComments.push(comment);
  }

  return c.json({ createdCount: createdComments.length, comments: createdComments }, 201);
});
