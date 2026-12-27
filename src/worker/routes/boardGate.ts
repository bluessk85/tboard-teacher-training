/**
 * HTTP-layer board access gates (distinct from pure policy in `@shared/boardAccess`).
 */

import type { Context } from "hono";
import type { Attachment, GuestRole, ShareMode, Visibility } from "@shared/types";
import { POLL_ATTACHMENT_TYPE } from "@shared/types";
import { normalizePollDefinition } from "@shared/poll";
import { getAuthorKey, isGuestUnlocked, isOwner } from "../lib/auth";
import type { AppEnv } from "../types";
import {
  asGuestRole,
  asVisibility,
  isBoardFrozen,
  isCommentsEnabled,
  isEditShareEnabled,
  isViewShareEnabled,
  resolveGuestCanComment,
  resolveGuestCanWrite,
  shareModeUnlocksPrivate,
} from "@shared/boardAccess";
import { boardSettingsFromRow, getShareMode } from "../lib/share";

export { asGuestRole, asVisibility };

export type BoardAccessRow = {
  id: string;
  visibility: Visibility;
  guest_role: GuestRole;
  settings_json: string;
  /** For rich password-denied payloads (snapshot GET). */
  slug?: string;
  title?: string;
  /** Password version for signed guest unlock grants. Never expose to clients. */
  guest_password_hash?: string | null;
};

/** Map a D1 board row (string enums) into a typed access row. */
export function boardAccessFromRow(row: {
  id: string;
  visibility: string;
  guest_role: string;
  settings_json: string;
  slug?: string;
  title?: string;
  guest_password_hash?: string | null;
}): BoardAccessRow {
  return {
    id: row.id,
    visibility: asVisibility(row.visibility),
    guest_role: asGuestRole(row.guest_role),
    settings_json: row.settings_json,
    slug: row.slug,
    title: row.title,
    guest_password_hash: row.guest_password_hash,
  };
}

export function sanitizeAttachments(
  raw:
    | {
        key: string;
        name: string;
        type: string;
        size: number;
        poll?: unknown;
        preview?: unknown;
        url?: string;
      }[]
    | undefined,
): Attachment[] | undefined {
  if (!raw) return undefined;
  const out: Attachment[] = [];
  let sawPoll = false;
  for (const a of raw) {
    if (a.type === POLL_ATTACHMENT_TYPE) {
      if (sawPoll) continue;
      const poll = normalizePollDefinition(a.poll);
      if (!poll) continue;
      sawPoll = true;
      out.push({
        key: a.key || `poll:${Date.now().toString(36)}`,
        name: "poll",
        type: POLL_ATTACHMENT_TYPE,
        size: 0,
        poll,
      });
      continue;
    }
    out.push(a as Attachment);
  }
  return out;
}

export type ReadableAccess = {
  owner: boolean;
  shareMode: ShareMode | null;
};

/** D1 board row or already-normalized access row. */
export type BoardAccessInput = {
  id: string;
  visibility: string;
  guest_role: string;
  settings_json: string;
  slug?: string;
  title?: string;
  guest_password_hash?: string | null;
};

/**
 * Owner always ok. Guests: private needs a share cookie/query; password needs unlock cookie.
 * `passwordDenied: "rich"` returns board title/slug for the unlock UI (snapshot GET).
 * Pass `shareMode` on the first GET — Set-Cookie is not visible to getCookie in the same request.
 */
export async function assertBoardReadable(
  c: Context<AppEnv>,
  rowInput: BoardAccessInput,
  opts?: { passwordDenied?: "plain" | "rich"; shareMode?: ShareMode | null },
): Promise<ReadableAccess | Response> {
  const row = boardAccessFromRow(rowInput);
  const owner = await isOwner(c);
  const shareMode = opts?.shareMode ?? getShareMode(c, row.id);
  if (owner) return { owner: true, shareMode };

  if (row.visibility === "private") {
    if (!shareModeUnlocksPrivate(shareMode)) {
      if (opts?.passwordDenied === "rich") {
        return c.json({ error: "Private board", code: "private" }, 403);
      }
      return c.json({ error: "Forbidden" }, 403);
    }
    const settings = boardSettingsFromRow(row.settings_json);
    if (shareMode === "view" && !isViewShareEnabled(settings)) {
      return c.json({ error: "보기 공유가 꺼져 있습니다.", code: "share_disabled" }, 403);
    }
    if (
      (shareMode === "edit" || shareMode === "submit") &&
      !isEditShareEnabled(settings, row.guest_role)
    ) {
      return c.json({ error: "편집 공유가 꺼져 있습니다.", code: "share_disabled" }, 403);
    }
    return { owner: false, shareMode };
  }

  if (
    row.visibility === "password" &&
    !(await isGuestUnlocked(c, row.id, row.guest_password_hash))
  ) {
    if (opts?.passwordDenied === "rich") {
      return c.json(
        {
          error: "Password required",
          code: "password_required",
          board: { title: row.title || "", slug: row.slug || "" },
          shareMode,
        },
        403,
      );
    }
    return c.json({ error: "Password required" }, 403);
  }

  return { owner: false, shareMode };
}

export function boardFrozenResponse(c: Context<AppEnv>) {
  return c.json({ error: "보드가 동결되어 있습니다.", code: "board_frozen" }, 403);
}

export async function assertBoardWritable(
  c: Context<AppEnv>,
  rowInput: BoardAccessInput,
): Promise<{ owner: boolean } | Response> {
  const row = boardAccessFromRow(rowInput);
  const access = await assertBoardReadable(c, row);
  if (access instanceof Response) return access;
  const settings = boardSettingsFromRow(row.settings_json);
  if (!access.owner && isBoardFrozen(settings)) return boardFrozenResponse(c);
  const canWrite = resolveGuestCanWrite({
    isOwner: access.owner,
    visibility: row.visibility,
    guestRole: row.guest_role,
    settings,
    shareMode: access.shareMode,
  });
  if (!canWrite) return c.json({ error: "Read-only", code: "read_only" }, 403);
  return { owner: access.owner };
}

export function commentsDisabledResponse(c: Context<AppEnv>) {
  return c.json({ error: "댓글이 비활성화되어 있습니다.", code: "comments_disabled" }, 403);
}

export function reactionsDisabledResponse(c: Context<AppEnv>) {
  return c.json({ error: "반응이 비활성화되어 있습니다.", code: "reactions_disabled" }, 403);
}

export async function assertBoardCommentable(
  c: Context<AppEnv>,
  rowInput: BoardAccessInput,
): Promise<{ owner: boolean } | Response> {
  const row = boardAccessFromRow(rowInput);
  const access = await assertBoardReadable(c, row);
  if (access instanceof Response) return access;
  const settings = boardSettingsFromRow(row.settings_json);
  if (!isCommentsEnabled(settings)) return commentsDisabledResponse(c);
  if (!access.owner && isBoardFrozen(settings)) return boardFrozenResponse(c);
  const canComment = resolveGuestCanComment({
    isOwner: access.owner,
    visibility: row.visibility,
    guestRole: row.guest_role,
    settings,
    shareMode: access.shareMode,
  });
  if (!canComment) return c.json({ error: "Read-only", code: "read_only" }, 403);
  return { owner: access.owner };
}

/**
 * Guest mutations that only need readable board + not frozen (poll vote).
 * Reaction path uses this for freeze, then guestCanReact for reactionsMode.
 */
export async function assertBoardGuestInteractive(
  c: Context<AppEnv>,
  rowInput: BoardAccessInput,
): Promise<ReadableAccess | Response> {
  const row = boardAccessFromRow(rowInput);
  const access = await assertBoardReadable(c, row);
  if (access instanceof Response) return access;
  const settings = boardSettingsFromRow(row.settings_json);
  if (!access.owner && isBoardFrozen(settings)) return boardFrozenResponse(c);
  return access;
}

/** Middleware: set authorKey on every API request. */
export async function authorKeyMiddleware(c: Context<AppEnv>, next: () => Promise<void>) {
  c.set("authorKey", getAuthorKey(c));
  await next();
}
