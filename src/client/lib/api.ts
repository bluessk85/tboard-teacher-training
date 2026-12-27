import type {
  Attachment,
  Board,
  BoardSnapshot,
  Comment,
  Connection,
  DashboardPayload,
  LinkPreview,
  PollView,
  Post,
  PostFields,
  PostPosition,
  ReactionSummary,
  Section,
  Shelf,
  BoardPage,
  CanvasObject,
} from "@shared/types";
import type { DocBlock } from "@shared/docBlocks";
import type {
  DocCellValue,
  DocDatabase,
  DocDbRow,
  DocDbView,
  DocPropDef,
} from "@shared/docDatabase";
import type { TipTapDoc } from "@shared/docYjs";
import type { McpConnection } from "@shared/mcpConnect";
import type {
  AiBoardAnswerResponse,
  AiBoardDesign,
  AiClassroomRadar,
  AiFeedbackDraft,
  AiFeedbackTone,
  AiStatusResponse,
  AiStudentHint,
} from "@shared/aiTypes";
import { encodeBoardSlug } from "@shared/utils";

export type DocCommentDto = {
  id: string;
  pageId: string;
  anchor: string;
  body: string;
  authorName: string;
  resolved: boolean;
  createdAt: string;
};

export type DocTemplateDto = {
  id: string;
  title: string;
  icon: string | null;
  content: TipTapDoc;
};

/** Body for POST /api/boards/:slug/posts */
export type CreatePostBody = {
  title?: string;
  body?: string;
  color?: string;
  authorName?: string;
  sectionId?: string | null;
  attachments?: Attachment[];
  position?: PostPosition;
  /** Custom field values keyed by CustomFieldDef.id */
  fields?: PostFields;
  status?: "published" | "pending" | "draft";
};

/** Body for PATCH /api/posts/:id */
export type UpdatePostBody = {
  title?: string;
  body?: string;
  color?: string;
  authorName?: string;
  sectionId?: string | null;
  attachments?: Attachment[];
  position?: Partial<PostPosition> | PostPosition;
  status?: "published" | "pending" | "draft";
  /** Custom field values keyed by CustomFieldDef.id (replace when present) */
  fields?: PostFields;
};

function boardApi(slug: string, rest = ""): string {
  return `/api/boards/${encodeBoardSlug(slug)}${rest}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: {
      ...(init?.body instanceof FormData ? {} : { "content-type": "application/json" }),
      ...(init?.headers || {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || res.statusText) as Error & {
      status: number;
      code?: string;
      data?: unknown;
    };
    err.status = res.status;
    err.code = (data as { code?: string }).code;
    err.data = data;
    throw err;
  }
  return data as T;
}

export const api = {
  me: () => request<{ isOwner: boolean }>("/api/me"),
  login: (password: string) =>
    request<{ ok: boolean }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  getDashboard: () => request<DashboardPayload>("/api/admin/dashboard"),
  setDashboardHidden: (id: string, hidden: boolean) =>
    request<{ boardId: string; hidden: boolean }>(`/api/admin/boards/${encodeURIComponent(id)}/dashboard-hidden`, {
      method: "PATCH",
      body: JSON.stringify({ hidden }),
    }),
  setBookmark: (id: string, bookmarked: boolean) =>
    request<{ board: Board }>(`/api/admin/boards/${id}/bookmark`, {
      method: "PATCH",
      body: JSON.stringify({ bookmarked }),
    }),
  createShelf: (title: string) =>
    request<{ shelf: Shelf }>("/api/admin/shelves", {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  updateShelf: (id: string, body: { title?: string; position?: number }) =>
    request<{ shelf: Shelf }>(`/api/admin/shelves/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteShelf: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/shelves/${id}`, { method: "DELETE" }),
  reorderShelves: (ids: string[]) =>
    request<{ shelves: Shelf[] }>("/api/admin/shelves/reorder", {
      method: "PATCH",
      body: JSON.stringify({ ids }),
    }),
  addBoardToShelf: (shelfId: string, boardId: string) =>
    request<{ shelf: Shelf }>(`/api/admin/shelves/${shelfId}/boards`, {
      method: "POST",
      body: JSON.stringify({ boardId }),
    }),
  removeBoardFromShelf: (shelfId: string, boardId: string) =>
    request<{ shelf: Shelf }>(`/api/admin/shelves/${shelfId}/boards/${boardId}`, {
      method: "DELETE",
    }),
  createBoard: (body: {
    title: string;
    description?: string;
    format?: string;
    visibility?: string;
    guestRole?: string;
    /** Gallery starter id; server seeds sections/posts. Unknown id → 400. */
    starterId?: string;
    nativeWhiteboard?: boolean;
  }) =>
    request<{ board: Board }>("/api/admin/boards", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateBoard: (id: string, body: Record<string, unknown>) =>
    request<{ board: Board }>(`/api/admin/boards/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteBoard: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/boards/${id}`, { method: "DELETE" }),
  cloneBoard: (id: string) =>
    request<{ board: Board }>(`/api/admin/boards/${id}/clone`, { method: "POST" }),
  reorderBoards: (ids: string[]) =>
    request<{ boards: Board[] }>("/api/admin/boards/reorder", {
      method: "PATCH",
      body: JSON.stringify({ ids }),
    }),
  reorderSections: (boardId: string, ids: string[]) =>
    request<{ sections: Section[] }>(`/api/admin/boards/${boardId}/sections/reorder`, {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  getBoard: (
    slug: string,
    opts?: { share?: "view" | "edit" | "submit" | null; section?: string | null },
  ) => {
    const q = new URLSearchParams();
    if (opts?.share) q.set("share", opts.share);
    if (opts?.section) q.set("section", opts.section);
    const qs = q.toString();
    return request<BoardSnapshot>(boardApi(slug, qs ? `?${qs}` : ""));
  },
  unlockBoard: (slug: string, password: string) =>
    request<{ ok: boolean }>(boardApi(slug, "/unlock"), {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  createPost: (slug: string, body: CreatePostBody) =>
    request<{ post: Post }>(boardApi(slug, "/posts"), {
      method: "POST",
      body: JSON.stringify(body),
    }),
  searchImages: (q: string, gif = false) =>
    request<{ results: { title: string; thumb: string; url: string; source: string }[] }>(
      `/api/image-search?q=${encodeURIComponent(q)}${gif ? "&gif=1" : ""}`,
    ),
  searchWeb: (q: string) =>
    request<{ results: { title: string; url: string; snippet: string }[] }>(
      `/api/web-search?q=${encodeURIComponent(q)}`,
    ),
  importMediaUrl: (url: string, boardSlug?: string) =>
    request<{ key: string; name: string; type: string; size: number; url: string }>(
      "/api/media/from-url",
      { method: "POST", body: JSON.stringify({ url, boardSlug }) },
    ),
  updatePost: (id: string, body: UpdatePostBody) =>
    request<{ post: Post }>(`/api/posts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deletePost: (id: string) =>
    request<{ ok: boolean }>(`/api/posts/${id}`, { method: "DELETE" }),
  approvePost: (id: string) =>
    request<{ post: Post }>(`/api/admin/posts/${id}/approve`, { method: "POST" }),
  addComment: (postId: string, body: { body: string; authorName?: string }) =>
    request<{ comment: Comment }>(`/api/posts/${postId}/comments`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** Owner-only server gate; guest/author delete not supported (no comments.author_key). */
  deleteComment: (id: string) =>
    request<{ ok: boolean }>(`/api/comments/${id}`, { method: "DELETE" }),
  toggleReaction: (postId: string, emoji: string) =>
    request<{ reactions: ReactionSummary[] }>(`/api/posts/${postId}/reactions`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    }),
  votePoll: (postId: string, optionIds: string[]) =>
    request<{ poll: PollView }>(`/api/posts/${postId}/poll/vote`, {
      method: "POST",
      body: JSON.stringify({ optionIds }),
    }),
  revealPollResults: (postId: string) =>
    request<{ poll: PollView }>(`/api/posts/${postId}/poll/reveal`, {
      method: "POST",
    }),
  closePoll: (postId: string) =>
    request<{ poll: PollView }>(`/api/posts/${postId}/poll/close`, {
      method: "POST",
    }),
  createSection: (boardId: string, title: string) =>
    request<{ section: Section }>(`/api/admin/boards/${boardId}/sections`, {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  updateSection: (id: string, body: { title?: string; position?: number }) =>
    request<{ section: Section }>(`/api/admin/sections/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteSection: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/sections/${id}`, { method: "DELETE" }),
  createConnection: (slug: string, fromPostId: string, toPostId: string) =>
    request<{ connection: Connection }>(boardApi(slug, "/connections"), {
      method: "POST",
      body: JSON.stringify({ fromPostId, toPostId }),
    }),
  deleteConnection: (id: string) =>
    request<{ ok: boolean }>(`/api/connections/${id}`, { method: "DELETE" }),
  createBoardPage: (slug: string, title: string) =>
    request<{ page: BoardPage }>(boardApi(slug, "/pages"), {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  updateBoardPage: (id: string, body: { title?: string; position?: number }) =>
    request<{ page: BoardPage }>(`/api/pages/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteBoardPage: (id: string) =>
    request<{ ok: boolean }>(`/api/pages/${id}`, { method: "DELETE" }),
  createCanvasObject: (slug: string, body: Record<string, unknown>) =>
    request<{ object: CanvasObject }>(boardApi(slug, "/canvas-objects"), {
      method: "POST",
      body: JSON.stringify(body),
    }),
  batchCreateCanvasObjects: (
    slug: string,
    pageId: string,
    objects: Record<string, unknown>[],
  ) =>
    request<{ objects: CanvasObject[] }>(boardApi(slug, "/canvas-objects/batch"), {
      method: "POST",
      body: JSON.stringify({ pageId, objects }),
    }),
  updateCanvasObject: (id: string, body: Record<string, unknown>) =>
    request<{ object: CanvasObject }>(`/api/canvas-objects/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteCanvasObject: (id: string) =>
    request<{ ok: boolean }>(`/api/canvas-objects/${id}`, { method: "DELETE" }),
  linkPreview: (url: string) =>
    request<{ preview: LinkPreview; warning?: string }>("/api/link-preview", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),
  getMcpConnect: () =>
    request<{
      url: string;
      origin: string;
      tokens: {
        id: string;
        name: string;
        prefix: string;
        createdAt: string;
        lastUsedAt: string | null;
      }[];
      hasLegacyKey: boolean;
      legacyKey: string | null;
    }>("/api/admin/mcp"),
  createMcpToken: (name: string) =>
    request<{
      token: string;
      record: {
        id: string;
        name: string;
        prefix: string;
        createdAt: string;
        lastUsedAt: string | null;
      };
    }>("/api/admin/mcp/tokens", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),
  deleteMcpToken: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/mcp/tokens/${id}`, { method: "DELETE" }),
  getMcpConnections: () =>
    request<{ connections: McpConnection[]; checkedAt: string }>(
      "/api/admin/mcp/connections",
    ),
  geocode: (q: string) =>
    request<{
      results: { id: string; label: string; lat: number; lng: number; kind?: string }[];
      error?: string;
    }>(`/api/geocode?q=${encodeURIComponent(q)}`),
  uploadMedia: async (file: File, boardSlug?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (boardSlug) form.append("boardSlug", boardSlug);
    return request<{
      key: string;
      name: string;
      type: string;
      size: number;
      url: string;
    }>("/api/media/upload", { method: "POST", body: form });
  },
  listDocs: (trash = false, q = "") => {
    const params = new URLSearchParams();
    if (trash) params.set("trash", "1");
    if (q.trim()) params.set("q", q.trim());
    const qs = params.toString();
    return request<{
      pages: {
        id: string;
        title: string;
        parentId: string | null;
        trashed: boolean;
        updatedAt: string;
        position?: number;
        icon?: string | null;
      }[];
    }>(`/api/admin/docs${qs ? `?${qs}` : ""}`);
  },
  getDoc: (id: string) =>
    request<{
      page: {
        id: string;
        title: string;
        parentId: string | null;
        trashed: boolean;
        shareToken: string | null;
        shareMode: "view" | "edit" | null;
        blocks: DocBlock[];
        content: TipTapDoc;
        yjsState: string | null;
        icon: string | null;
        coverUrl: string | null;
        createdAt: string;
        updatedAt: string;
      };
      comments: DocCommentDto[];
      history: { id: string; title: string; content: TipTapDoc; createdAt: string }[];
    }>(`/api/admin/docs/${id}`),
  createDoc: (body: { title?: string; parentId?: string; templateId?: string } = {}) =>
    request<{
      page: {
        id: string;
        title: string;
        parentId: string | null;
        updatedAt: string;
        content?: TipTapDoc;
      };
    }>("/api/admin/docs", { method: "POST", body: JSON.stringify(body) }),
  updateDoc: (
    id: string,
    body: {
      title?: string;
      blocks?: DocBlock[];
      content?: TipTapDoc;
      parentId?: string | null;
      icon?: string | null;
      coverUrl?: string | null;
      position?: number;
    },
  ) =>
    request<{ page: { id: string; updatedAt: string; content?: TipTapDoc } }>(
      `/api/admin/docs/${id}`,
      { method: "PATCH", body: JSON.stringify(body) },
    ),
  trashDoc: (id: string) =>
    request<{ page: { id: string } }>(`/api/admin/docs/${id}/trash`, { method: "POST" }),
  restoreDoc: (id: string) =>
    request<{ page: { id: string } }>(`/api/admin/docs/${id}/restore`, { method: "POST" }),
  deleteDoc: (id: string) => request<{ ok: boolean }>(`/api/admin/docs/${id}`, { method: "DELETE" }),
  shareDoc: (id: string, mode: "view" | "edit" = "view") =>
    request<{ token: string; mode: string }>(`/api/admin/docs/${id}/share`, {
      method: "POST",
      body: JSON.stringify({ mode }),
    }),
  unshareDoc: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/docs/${id}/share`, { method: "DELETE" }),
  exportDoc: (id: string, format: "md" | "json" = "md") =>
    fetch(`/api/admin/docs/${id}/export?format=${format}`, { credentials: "include" }),
  restoreDocHistory: (id: string, historyId: string) =>
    request<{ page: { id: string } }>(`/api/admin/docs/${id}/history/${historyId}/restore`, {
      method: "POST",
    }),
  listDocTemplates: () =>
    request<{ templates: DocTemplateDto[] }>("/api/admin/docs/templates"),
  addDocComment: (id: string, body: string, authorName = "오너", anchor = "") =>
    request<{ comment: DocCommentDto }>(`/api/admin/docs/${id}/comments`, {
      method: "POST",
      body: JSON.stringify({ body, authorName, anchor }),
    }),
  resolveDocComment: (id: string, commentId: string) =>
    request<{ ok: boolean }>(`/api/admin/docs/${id}/comments/${commentId}/resolve`, {
      method: "POST",
    }),
  getSharedDoc: (token: string) =>
    request<{
      page: {
        id: string;
        title: string;
        blocks: DocBlock[];
        content: TipTapDoc;
        yjsState: string | null;
        icon: string | null;
        coverUrl: string | null;
        shareMode: "view" | "edit" | null;
      };
      databases: DocDatabase[];
      children: { id: string; title: string }[];
      comments: DocCommentDto[];
      canEdit: boolean;
    }>(`/api/docs/shared/${encodeURIComponent(token)}`),
  addSharedDocComment: (token: string, body: string, authorName = "손님", anchor = "") =>
    request<{ comment: DocCommentDto }>(`/api/docs/shared/${encodeURIComponent(token)}/comments`, {
      method: "POST",
      body: JSON.stringify({ body, authorName, anchor }),
    }),
  createDocDatabase: (title = "") =>
    request<{ database: DocDatabase }>("/api/admin/docs/databases", {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  getDocDatabase: (id: string) =>
    request<{ database: DocDatabase }>(`/api/admin/docs/databases/${id}`),
  updateDocDatabase: (
    id: string,
    body: { title?: string; properties?: DocPropDef[]; views?: DocDbView[] },
  ) =>
    request<{ database: DocDatabase }>(`/api/admin/docs/databases/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  addDocDatabaseRow: (id: string) =>
    request<{ row: DocDbRow }>(`/api/admin/docs/databases/${id}/rows`, { method: "POST" }),
  updateDocDatabaseRow: (id: string, rowId: string, cells: Record<string, DocCellValue>) =>
    request<{ row: DocDbRow }>(`/api/admin/docs/databases/${id}/rows/${rowId}`, {
      method: "PATCH",
      body: JSON.stringify({ cells }),
    }),
  deleteDocDatabaseRow: (id: string, rowId: string) =>
    request<{ ok: boolean }>(`/api/admin/docs/databases/${id}/rows/${rowId}`, { method: "DELETE" }),

  // Cloudflare Workers AI classroom endpoints
  aiStatus: () => request<AiStatusResponse>("/api/ai/status"),
  aiDesignBoard: (body: { prompt?: string; createNow?: boolean; design?: AiBoardDesign }) =>
    request<{ board?: Board; design: AiBoardDesign; model: string }>("/api/admin/ai/design-board", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  aiStudentHint: (slug: string, body: { title?: string; body?: string }) =>
    request<{ hint: AiStudentHint; model: string }>(`/api/boards/${encodeBoardSlug(slug)}/ai/hint`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  aiAskBoard: (boardId: string, body: { prompt: string; sectionId?: string }) =>
    request<AiBoardAnswerResponse>(`/api/admin/boards/${encodeURIComponent(boardId)}/ai/ask`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  aiClassroomRadar: (
    boardId: string,
    body?: { sectionId?: string | null; customPrompt?: string },
  ) =>
    request<{ radar: AiClassroomRadar; model: string; analyzedCount: number; totalCount?: number }>(
      `/api/admin/boards/${boardId}/ai/radar`,
      {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      },
    ),
  aiFeedbackDrafts: (
    boardId: string,
    body?: {
      sectionId?: string | null;
      tone?: AiFeedbackTone;
      onlyUncommented?: boolean;
      customPrompt?: string;
      postIds?: string[];
    },
    signal?: AbortSignal,
  ) =>
    request<{ drafts: AiFeedbackDraft[]; model: string; analyzedCount: number; totalCount: number; remainingPostIds?: string[]; missingPostIds?: string[] }>(
      `/api/admin/boards/${boardId}/ai/feedback-drafts`,
      {
        method: "POST",
        body: JSON.stringify({ ...body, batchProtocol: 1 }),
        signal,
      },
    ),
  aiFeedbackApply: (
    boardId: string,
    body: { authorName?: string; items: { postId: string; comment: string }[] },
  ) =>
    request<{ createdCount: number; comments: Comment[] }>(
      `/api/admin/boards/${boardId}/ai/feedback-apply`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
};
