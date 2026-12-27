import type {
  Attachment,
  PollDefinition,
  PollView,
} from "./types";
import { POLL_ATTACHMENT_TYPE } from "./types";

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 8;
const MAX_QUESTION = 200;
const ANON_VOTER = "익명";

export function extractPollDefinition(attachments: Attachment[]): PollDefinition | null {
  const att = attachments.find((a) => a.type === POLL_ATTACHMENT_TYPE && a.poll);
  return att?.poll ?? null;
}

export function normalizePollDefinition(raw: unknown): PollDefinition | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode;
  if (mode !== "single" && mode !== "multi" && mode !== "quiz") return null;
  const resultVisibility =
    obj.resultVisibility === "author_reveal" ? "author_reveal" : "after_vote";
  const resultsVisible = obj.resultsVisible === true;
  if (!Array.isArray(obj.options)) return null;
  const options = obj.options
    .map((o) => {
      if (!o || typeof o !== "object") return null;
      const row = o as Record<string, unknown>;
      const id = typeof row.id === "string" ? row.id.trim() : "";
      const label = typeof row.label === "string" ? row.label.trim() : "";
      if (!id || !label) return null;
      return { id: id.slice(0, 32), label: label.slice(0, 120) };
    })
    .filter(Boolean) as { id: string; label: string }[];
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) return null;
  const ids = new Set(options.map((o) => o.id));
  if (ids.size !== options.length) return null;

  const question =
    typeof obj.question === "string" ? obj.question.trim().slice(0, MAX_QUESTION) : "";
  const closed = obj.closed === true;

  const base: PollDefinition = {
    mode,
    options,
    resultVisibility,
    resultsVisible,
    ...(question ? { question } : {}),
    ...(closed ? { closed: true } : {}),
  };

  const correctOptionId =
    typeof obj.correctOptionId === "string" ? obj.correctOptionId : undefined;
  if (mode === "quiz") {
    if (!correctOptionId || !ids.has(correctOptionId)) return null;
    return { ...base, correctOptionId };
  }
  return base;
}

export function validateVoteOptions(
  def: PollDefinition,
  optionIds: string[],
): string | null {
  const unique = [...new Set(optionIds.filter((id) => typeof id === "string" && id))];
  if (unique.length === 0) return "optionIds required";
  const allowed = new Set(def.options.map((o) => o.id));
  if (unique.some((id) => !allowed.has(id))) return "invalid option";
  if (def.mode === "single" || def.mode === "quiz") {
    if (unique.length !== 1) return "single choice required";
  }
  return null;
}

type PollVote = {
  authorKey: string;
  optionIds: string[];
};

type BuildPollViewInput = {
  def: PollDefinition;
  votes: PollVote[];
  viewerAuthorKey: string;
  postAuthorKey?: string | null;
  isOwner?: boolean;
  /**
   * Board owner (session) — cookie `tboard_author_key` is per-browser, so the
   * real author often loses reveal rights on another device. Owner always can.
   * Alias of `isOwner` for callers that use the main-branch name.
   */
  viewerIsBoardOwner?: boolean;
  nameByAuthorKey?: ReadonlyMap<string, string>;
};

export type PollShowResultsInput = {
  readonly closed: boolean;
  readonly isOwner: boolean;
  readonly isAuthor: boolean;
  readonly resultVisibility: "after_vote" | "author_reveal";
  readonly resultsVisible: boolean;
  readonly hasVoted: boolean;
};

/** This viewer sees tally bars. Keep scripts/check-poll-reveal.mjs in sync. */
export function pollShowResults({
  closed,
  isOwner,
  isAuthor,
  resultVisibility,
  resultsVisible,
  hasVoted,
}: PollShowResultsInput): boolean {
  if (closed) return true;
  if (isOwner || isAuthor) return true;
  switch (resultVisibility) {
    case "after_vote":
      return hasVoted;
    case "author_reveal":
      return resultsVisible === true;
    default: {
      const _exhaustive: never = resultVisibility;
      return _exhaustive;
    }
  }
}

export function talliesFromVotes(
  def: PollDefinition,
  votes: { optionIds: string[] }[],
): { tallies: Record<string, number>; voterCount: number } {
  const tallies: Record<string, number> = {};
  for (const opt of def.options) tallies[opt.id] = 0;
  for (const v of votes) {
    for (const oid of v.optionIds) {
      if (oid in tallies) tallies[oid] += 1;
    }
  }
  return { tallies, voterCount: votes.length };
}

function leadingOptionIdsFromTallies(
  optionIds: readonly string[],
  tallies: Record<string, number>,
): string[] {
  let max = 0;
  for (const id of optionIds) {
    const n = tallies[id] ?? 0;
    if (n > max) max = n;
  }
  if (max === 0) return [];
  return optionIds.filter((id) => (tallies[id] ?? 0) === max);
}

function votersByOptionForStaff(
  options: PollDefinition["options"],
  votes: readonly PollVote[],
  nameByAuthorKey: ReadonlyMap<string, string>,
): { optionId: string; names: string[] }[] {
  return options.map((opt) => {
    const names: string[] = [];
    for (const vote of votes) {
      if (!vote.optionIds.includes(opt.id)) continue;
      const raw = nameByAuthorKey.get(vote.authorKey);
      const trimmed = raw?.trim() ?? "";
      names.push(trimmed || ANON_VOTER);
    }
    names.sort((a, b) => a.localeCompare(b, "ko"));
    return { optionId: opt.id, names };
  });
}

export function buildPollView({
  def,
  votes,
  viewerAuthorKey,
  postAuthorKey,
  isOwner,
  viewerIsBoardOwner = false,
  nameByAuthorKey,
}: BuildPollViewInput): PollView {
  const mine = votes.find((v) => v.authorKey === viewerAuthorKey);
  const hasVoted = Boolean(mine);
  const resultVisibility = def.resultVisibility === "author_reveal" ? "author_reveal" : "after_vote";
  const resultsVisible = def.resultsVisible === true;
  const isAuthor = Boolean(postAuthorKey) && postAuthorKey === viewerAuthorKey;
  const owner = isOwner === true || viewerIsBoardOwner === true;
  const closed = def.closed === true;
  const staff = owner || isAuthor;
  const vis: PollShowResultsInput = {
    closed,
    isOwner: owner,
    isAuthor,
    resultVisibility,
    resultsVisible,
    hasVoted,
  };
  const showResults = pollShowResults(vis);
  const peeking =
    staff &&
    !closed &&
    !(resultVisibility === "after_vote" && hasVoted) &&
    !(resultVisibility === "author_reveal" && resultsVisible);
  // author cookie OR board owner (lost cookie on another device)
  const canRevealResults =
    resultVisibility === "author_reveal" &&
    !resultsVisible &&
    !closed &&
    (isAuthor || owner);
  const { tallies } = talliesFromVotes(def, votes);
  const question =
    typeof def.question === "string" ? def.question.trim().slice(0, MAX_QUESTION) : "";
  return {
    mode: def.mode,
    options: def.options.map((o) => ({
      id: o.id,
      label: o.label,
      ...(showResults ? { count: tallies[o.id] ?? 0 } : {}),
    })),
    hasVoted,
    myOptionIds: mine?.optionIds ?? [],
    showResults,
    canRevealResults,
    resultsVisible,
    resultVisibility,
    closed,
    canVote: !closed,
    canClose: !closed && staff,
    peeking,
    ...(question ? { question } : {}),
    ...(showResults
      ? {
          totalVoters: votes.length,
          leadingOptionIds: leadingOptionIdsFromTallies(
            def.options.map((o) => o.id),
            tallies,
          ),
          ...(def.mode === "quiz" && def.correctOptionId
            ? { correctOptionId: def.correctOptionId }
            : {}),
        }
      : {}),
    ...(staff && nameByAuthorKey
      ? { votersByOption: votersByOptionForStaff(def.options, votes, nameByAuthorKey) }
      : {}),
  };
}

export function pollAttachment(def: PollDefinition): Attachment {
  return {
    key: `poll:${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    name: "poll",
    type: POLL_ATTACHMENT_TYPE,
    size: 0,
    poll: def,
  };
}
