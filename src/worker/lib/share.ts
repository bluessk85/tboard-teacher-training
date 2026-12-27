import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Context } from "hono";
import type { BoardSettings, ShareMode } from "@shared/types";
import { parseJson } from "@shared/utils";
import type { AppEnv } from "../types";
import { cookieSecure } from "./cookies";

/** Cookie helpers + settings JSON only. Pure policy: `@shared/boardAccess`. */

const SHARE_COOKIE_PREFIX = "tboard_share_";
const DOC_SHARE_COOKIE_PREFIX = "tboard_doc_share_";
const BREAKOUT_COOKIE_PREFIX = "tboard_breakout_";
const SHARE_TTL_SEC = 60 * 60 * 24 * 30;

export function shareCookieName(boardId: string): string {
  return `${SHARE_COOKIE_PREFIX}${boardId}`;
}

export function breakoutCookieName(boardId: string): string {
  return `${BREAKOUT_COOKIE_PREFIX}${boardId}`;
}

export function parseShareMode(value: string | null | undefined): ShareMode | null {
  if (value === "view" || value === "edit" || value === "submit") return value;
  return null;
}

export function getShareMode(c: Context<AppEnv>, boardId: string): ShareMode | null {
  return parseShareMode(getCookie(c, shareCookieName(boardId)));
}

export function setShareMode(
  c: Context<AppEnv>,
  boardId: string,
  mode: ShareMode,
): void {
  setCookie(c, shareCookieName(boardId), mode, {
    httpOnly: true,
    secure: cookieSecure(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SHARE_TTL_SEC,
  });
}

export function getBreakoutSectionId(c: Context<AppEnv>, boardId: string): string | null {
  const v = getCookie(c, breakoutCookieName(boardId));
  return v && v.length > 0 ? v : null;
}

export function setBreakoutSectionId(
  c: Context<AppEnv>,
  boardId: string,
  sectionId: string | null,
): void {
  const name = breakoutCookieName(boardId);
  if (!sectionId) {
    deleteCookie(c, name, { path: "/" });
    return;
  }
  setCookie(c, name, sectionId, {
    httpOnly: true,
    secure: cookieSecure(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SHARE_TTL_SEC,
  });
}

export type DocShareModeName = "view" | "edit";

export function docShareCookieName(pageId: string): string {
  return `${DOC_SHARE_COOKIE_PREFIX}${pageId}`;
}

export function getDocShareMode(c: Context<AppEnv>, pageId: string): DocShareModeName | null {
  const v = getCookie(c, docShareCookieName(pageId));
  return v === "view" || v === "edit" ? v : null;
}

export function setDocShareMode(
  c: Context<AppEnv>,
  pageId: string,
  mode: DocShareModeName,
): void {
  setCookie(c, docShareCookieName(pageId), mode, {
    httpOnly: true,
    secure: cookieSecure(c),
    sameSite: "Lax",
    path: "/",
    maxAge: SHARE_TTL_SEC,
  });
}

/** @deprecated use setDocShareMode */
export function setDocShareView(c: Context<AppEnv>, pageId: string): void {
  setDocShareMode(c, pageId, "view");
}

export function boardSettingsFromRow(settingsJson: string): BoardSettings {
  return parseJson<BoardSettings>(settingsJson, {});
}
