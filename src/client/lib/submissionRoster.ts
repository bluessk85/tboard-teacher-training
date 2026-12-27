import type { Post } from "@shared/types";
import { AUTHOR_NAME_MAX, normalizeAuthorName } from "@shared/utils";

export type RosterEntry = {
  name: string;
  key: string;
};

export type SubmissionSummary = {
  total: number;
  submitted: number;
  missing: number;
};

export const SUBMISSION_ROSTER_EVENT = "tboard:submission-roster-changed";

export function rosterStorageKey(boardId: string): string {
  return `tboard_submission_roster:${boardId}`;
}

export function nameKey(raw: string): string {
  return normalizeAuthorName(raw)
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("ko-KR");
}

export function parseRoster(raw: string): RosterEntry[] {
  const seen = new Set<string>();
  const entries: RosterEntry[] = [];
  for (const part of raw.split(/[\n,，、;；]+/)) {
    const name = part.trim().replace(/\s+/g, " ").slice(0, AUTHOR_NAME_MAX);
    if (!name) continue;
    const key = nameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ name, key });
  }
  return entries;
}

export function readRoster(boardId: string): string {
  try {
    return localStorage.getItem(rosterStorageKey(boardId)) ?? "";
  } catch {
    return "";
  }
}

export function saveRoster(boardId: string, value: string): boolean {
  try {
    localStorage.setItem(rosterStorageKey(boardId), value);
  } catch {
    return false;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(SUBMISSION_ROSTER_EVENT, { detail: { boardId } }),
    );
  }
  return true;
}

/** Published posts count as submissions, matching SubmissionCheckModal. */
export function summarizeRoster(
  posts: readonly Post[],
  rosterText: string,
): SubmissionSummary {
  const roster = parseRoster(rosterText);
  const submittedKeys = new Set<string>();
  for (const post of posts) {
    if (post.status !== "published") continue;
    submittedKeys.add(nameKey(normalizeAuthorName(post.authorName)));
  }
  const submitted = roster.filter((entry) => submittedKeys.has(entry.key)).length;
  return {
    total: roster.length,
    submitted,
    missing: roster.length - submitted,
  };
}