/**
 * Pure board access / interaction policy (no Hono, no cookies).
 * Worker `share.ts` re-exports cookie helpers; client may import this module.
 * Check scripts: `node --experimental-strip-types scripts/check-board-access.mjs`
 */

import type {
  BoardFormat,
  BoardSettings,
  GuestRole,
  ReactionsMode,
  ShareMode,
  Visibility,
} from "./types";

/** Heart / thumb modes allow only these emojis (must match PostCard). */
export const REACTION_HEART_EMOJI = "❤️";
export const REACTION_THUMB_EMOJI = "👍";

/** Unknown stored values (for example "unlisted") stay closed. */
export function asVisibility(value: string | null | undefined): Visibility {
  if (value === "private" || value === "password" || value === "public") return value;
  return "private";
}

/** Unknown stored roles cannot write or comment. */
export function asGuestRole(value: string | null | undefined): GuestRole {
  if (
    value === "reader" ||
    value === "commenter" ||
    value === "writer" ||
    value === "moderator"
  ) {
    return value;
  }
  return "reader";
}

export function isEditShareEnabled(
  settings: BoardSettings,
  guestRole: GuestRole,
): boolean {
  if (typeof settings.editShareEnabled === "boolean") return settings.editShareEnabled;
  return (
    guestRole === "commenter" ||
    guestRole === "writer" ||
    guestRole === "moderator"
  );
}

export function isViewShareEnabled(settings: BoardSettings): boolean {
  return settings.viewShareEnabled !== false;
}

/** Lesson freeze — owner bypasses write/comment/react when feature is on. */
export function isBoardFrozen(settings: BoardSettings): boolean {
  return settings.frozen === true;
}

/** Comments on by default. When false, blocks owner and guests (unlike freeze). */
export function isCommentsEnabled(settings: BoardSettings): boolean {
  return settings.commentsEnabled !== false;
}

/** Parse a raw mode string/value; default `"all"`. */
export function parseReactionsMode(value: unknown): ReactionsMode {
  if (value === "all" || value === "heart" || value === "thumb" || value === "off") {
    return value;
  }
  return "all";
}

/** Default `"all"` when unset or invalid. */
export function getReactionsMode(settings: BoardSettings): ReactionsMode {
  return parseReactionsMode(settings.reactionsMode);
}

/** Timestamps off by default. */
export function isShowTimestamps(settings: BoardSettings): boolean {
  return settings.showTimestamps === true;
}

export function isRequireDisplayName(settings: BoardSettings): boolean {
  return settings.requireDisplayName === true;
}

/** Empty, whitespace, or the default placeholder "익명". */
export function isBlankAuthorName(name: string | undefined | null): boolean {
  const n = (name || "").trim();
  return !n || n === "익명";
}

/** Padlet: columns and rows always have sections; the settings toggle cannot turn them off. */
export function formatRequiresSections(format: BoardFormat): boolean {
  return format === "columns" || format === "rows";
}

/** Sandbox never uses sections; wall sections are optional. */
export function formatForbidsSections(format: BoardFormat): boolean {
  return format === "sandbox";
}

export function sectionsEnabledForFormat(
  format: BoardFormat,
  settingsEnabled: boolean | undefined,
): boolean {
  if (formatRequiresSections(format)) return true;
  if (formatForbidsSections(format)) return false;
  return Boolean(settingsEnabled);
}

/** Owner-facing name for a section in this format (열 / 행 / 구간 / 섹션). */
export function sectionUnitLabel(format: BoardFormat): string {
  switch (format) {
    case "columns":
      return "열";
    case "rows":
      return "행";
    case "timeline":
      return "구간";
    case "wall":
    case "grid":
    case "stream":
    case "map":
    case "table":
    case "sandbox":
      return "섹션";
  }
}

/**
 * Whether `emoji` is allowed for the given reactionsMode.
 * - all: any emoji allowed at API layer
 * - heart / thumb: single emoji
 * - off: none
 */
export function isReactionEmojiAllowed(mode: ReactionsMode, emoji: string): boolean {
  if (mode === "off") return false;
  if (mode === "heart") return emoji === REACTION_HEART_EMOJI;
  if (mode === "thumb") return emoji === REACTION_THUMB_EMOJI;
  return true;
}

/**
 * React create/toggle: `"off"` blocks everyone including owner.
 * Freeze still owner-bypasses when mode is not off.
 * Poll vote must NOT use this helper.
 */
export function guestCanReact(opts: {
  isOwner: boolean;
  settings: BoardSettings;
}): boolean {
  if (getReactionsMode(opts.settings) === "off") return false;
  if (opts.isOwner) return true;
  if (isBoardFrozen(opts.settings)) return false;
  return true;
}

export function guestRoleCanWrite(role: GuestRole | string): boolean {
  return role === "writer" || role === "moderator";
}

export function guestRoleCanComment(role: GuestRole | string): boolean {
  return role === "commenter" || role === "writer" || role === "moderator";
}

/** Share query/cookie is the access grant for private boards (owner-only URL stays blocked). */
export function shareModeUnlocksPrivate(
  shareMode: ShareMode | null,
): shareMode is ShareMode {
  return shareMode === "view" || shareMode === "edit" || shareMode === "submit";
}

export function resolveGuestCanWrite(opts: {
  isOwner: boolean;
  visibility: Visibility;
  guestRole: GuestRole;
  settings: BoardSettings;
  shareMode: ShareMode | null;
}): boolean {
  const visibility = asVisibility(opts.visibility);
  const guestRole = asGuestRole(opts.guestRole);
  if (opts.isOwner) return true;
  if (isBoardFrozen(opts.settings)) return false;
  if (visibility === "private" && !shareModeUnlocksPrivate(opts.shareMode)) {
    return false;
  }

  if (opts.shareMode === "view") return false;
  if (opts.shareMode === "edit" || opts.shareMode === "submit") {
    // Blind submit uses the same write gate as edit share.
    return (
      isEditShareEnabled(opts.settings, guestRole) &&
      guestRoleCanWrite(guestRole)
    );
  }

  return guestRoleCanWrite(guestRole);
}

/**
 * Comment access: commentsEnabled false blocks everyone (including owner).
 * When on: owner always (freeze bypass); guests need role + not private/view/frozen.
 */
export function resolveGuestCanComment(opts: {
  isOwner: boolean;
  visibility: Visibility;
  guestRole: GuestRole;
  settings: BoardSettings;
  shareMode: ShareMode | null;
}): boolean {
  const visibility = asVisibility(opts.visibility);
  const guestRole = asGuestRole(opts.guestRole);
  if (!isCommentsEnabled(opts.settings)) return false;
  if (opts.isOwner) return true;
  if (isBoardFrozen(opts.settings)) return false;
  if (visibility === "private" && !shareModeUnlocksPrivate(opts.shareMode)) {
    return false;
  }

  // share=submit is write-only (no comments) — reduces peeking via threads.
  if (opts.shareMode === "view" || opts.shareMode === "submit") return false;
  if (opts.shareMode === "edit") {
    return (
      isEditShareEnabled(opts.settings, guestRole) &&
      guestRoleCanComment(guestRole)
    );
  }

  return guestRoleCanComment(guestRole);
}

