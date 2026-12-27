import type { BoardFormat } from "./types";

function assertNever(x: never): never {
  throw new Error(`unexpected board format: ${String(x)}`);
}

/** Columns/table/map/sandbox keep format chrome when there are zero posts. */
function keepsChromeWhenEmpty(format: BoardFormat): boolean {
  switch (format) {
    case "columns":
    case "table":
    case "map":
    case "sandbox":
      return true;
    case "wall":
    case "grid":
    case "stream":
    case "rows":
    case "timeline":
      return false;
    default:
      return assertNever(format);
  }
}

function trimmedSearchQuery(raw: string): string {
  return raw.trim();
}

function isBoardSearchActive(raw: string): boolean {
  return trimmedSearchQuery(raw).length > 0;
}

/** Keep the active scope visible even after the search panel closes. */
export function boardSearchStatus(raw: string, matchCount: number, hasFilters: boolean): string | null {
  const q = trimmedSearchQuery(raw);
  if (q) return `「${q}」 ${matchCount}건${hasFilters ? " · 필터 적용" : ""}`;
  return hasFilters ? `필터 적용 · ${matchCount}건` : null;
}

/**
 * LayoutEmpty is the true empty-board panel — never a search miss, never
 * columns/table/map/sandbox (those keep trays / thead / canvas).
 */
export function shouldShowLayoutEmpty(opts: {
  readonly format: BoardFormat;
  readonly searchQuery: string;
  readonly filteredCount: number;
}): boolean {
  if (keepsChromeWhenEmpty(opts.format)) return false;
  if (isBoardSearchActive(opts.searchQuery)) return false;
  return opts.filteredCount === 0;
}

/** Archive trays marked `(검색만)` stay off the layout until search (or a permalink) reveals them. */
export function isSearchOnlySectionTitle(title: string): boolean {
  return /\(\s*검색만\s*\)/.test(title);
}

export function layoutWithoutSearchOnlyArchive<
  S extends { readonly id: string; readonly title: string },
  P extends { readonly id: string; readonly sectionId?: string | null },
>(opts: {
  readonly sections: readonly S[];
  readonly posts: readonly P[];
  readonly searchQuery: string;
  readonly revealPostId?: string | null;
}): { sections: S[]; posts: P[] } {
  const searching = isBoardSearchActive(opts.searchQuery);
  const archiveIds = new Set(
    opts.sections.filter((s) => isSearchOnlySectionTitle(s.title)).map((s) => s.id),
  );
  if (archiveIds.size === 0) {
    return { sections: [...opts.sections], posts: [...opts.posts] };
  }
  if (searching) {
    return {
      sections: opts.sections.filter((s) => opts.posts.some((p) => p.sectionId === s.id)),
      posts: [...opts.posts],
    };
  }
  const reveal = opts.revealPostId
    ? opts.posts.find((p) => p.id === opts.revealPostId)
    : undefined;
  const revealArchiveId =
    reveal && reveal.sectionId && archiveIds.has(reveal.sectionId) ? reveal.sectionId : null;
  const posts = opts.posts.filter(
    (p) => !p.sectionId || !archiveIds.has(p.sectionId) || p.id === reveal?.id,
  );
  const sections = opts.sections.filter((s) => !archiveIds.has(s.id) || s.id === revealArchiveId);
  return { sections, posts };
}
