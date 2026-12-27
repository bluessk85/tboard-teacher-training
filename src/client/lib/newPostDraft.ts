import type { Attachment, PollDefinition } from "@shared/types";

export type NewPostDraft = {
  version: 1;
  boardId: string;
  updatedAt: string;
  title: string;
  body: string;
  authorName: string;
  color: string;
  sectionId: string | null;
  fieldValues: Record<string, string>;
  attachments: Attachment[];
  pollEnabled: boolean;
  poll: PollDefinition;
  scheduledAt: string;
};

export type NewPostDraftInput = Omit<
  NewPostDraft,
  "version" | "boardId" | "updatedAt"
>;

const KEY_PREFIX = "tboard_new_post_draft:";

export function newPostDraftKey(boardId: string): string {
  return `${KEY_PREFIX}${boardId}`;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item;
  }
  return out;
}

/**
 * Restores only a matching, well-formed new-post draft. A corrupt or stale
 * entry is treated as empty rather than breaking the composer.
 */
export function readNewPostDraft(boardId: string): NewPostDraft | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(newPostDraftKey(boardId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NewPostDraft> | null;
    if (!parsed || parsed.version !== 1 || parsed.boardId !== boardId) return null;
    if (!Array.isArray(parsed.attachments) || !parsed.poll) return null;
    return {
      version: 1,
      boardId,
      updatedAt:
        typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      title: typeof parsed.title === "string" ? parsed.title : "",
      body: typeof parsed.body === "string" ? parsed.body : "",
      authorName: typeof parsed.authorName === "string" ? parsed.authorName : "",
      color: typeof parsed.color === "string" ? parsed.color : "",
      sectionId: typeof parsed.sectionId === "string" ? parsed.sectionId : null,
      fieldValues: stringRecord(parsed.fieldValues),
      attachments: parsed.attachments,
      pollEnabled: parsed.pollEnabled === true,
      poll: parsed.poll,
      scheduledAt: typeof parsed.scheduledAt === "string" ? parsed.scheduledAt : "",
    };
  } catch {
    return null;
  }
}

export function saveNewPostDraft(
  boardId: string,
  draft: NewPostDraftInput,
): boolean {
  const store = storage();
  if (!store) return false;
  try {
    const value: NewPostDraft = {
      ...draft,
      version: 1,
      boardId,
      updatedAt: new Date().toISOString(),
    };
    store.setItem(newPostDraftKey(boardId), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearNewPostDraft(boardId: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(newPostDraftKey(boardId));
  } catch {
    // Storage can be unavailable in private/embedded contexts.
  }
}