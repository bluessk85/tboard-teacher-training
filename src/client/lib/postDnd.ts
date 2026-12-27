import type { Post } from "@shared/types";

export type SectionBucket = {
  id: string;
  title: string;
  posts: Post[];
};

/** Group posts by section; orphans / unknown sectionId go to the first section. */
export function groupPostsBySections(
  sections: { id: string; title: string; position?: number }[],
  posts: Post[],
  fallback?: { id?: string; title?: string },
): SectionBucket[] {
  const cols = sections.length
    ? [...sections].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    : [
        {
          id: fallback?.id || "default",
          title: fallback?.title || "섹션",
          position: 0,
        },
      ];
  const knownIds = new Set(cols.map((c) => c.id));
  const firstId = cols[0]!.id;
  return cols.map((section) => ({
    id: section.id,
    title: section.title,
    posts: posts.filter((p) => {
      if (p.sectionId === section.id) return true;
      const orphan = p.sectionId == null || !knownIds.has(p.sectionId);
      return orphan && section.id === firstId;
    }),
  }));
}

export type PostPlacement = {
  id: string;
  sectionId: string | null;
  order: number;
};

export function arrayMove<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function findBucketId(buckets: SectionBucket[], itemId: string): string | null {
  for (const bucket of buckets) {
    if (bucket.posts.some((p) => p.id === itemId)) return bucket.id;
  }
  return null;
}

export function applyPostDrag(
  buckets: SectionBucket[],
  activeId: string,
  overId: string,
): SectionBucket[] | null {
  const activeBucketId = findBucketId(buckets, activeId);
  if (!activeBucketId) return null;

  let overBucketId = findBucketId(buckets, overId);
  if (!overBucketId) {
    // dropped on empty section container
    if (buckets.some((b) => b.id === overId)) overBucketId = overId;
  }
  if (!overBucketId) return null;

  const next = buckets.map((b) => ({ ...b, posts: [...b.posts] }));
  const from = next.find((b) => b.id === activeBucketId)!;
  const to = next.find((b) => b.id === overBucketId)!;
  const fromIndex = from.posts.findIndex((p) => p.id === activeId);
  if (fromIndex < 0) return null;
  const [moved] = from.posts.splice(fromIndex, 1);

  if (activeBucketId === overBucketId) {
    let toIndex = to.posts.findIndex((p) => p.id === overId);
    if (toIndex < 0) toIndex = to.posts.length;
    // when moving down in same list, account for removal
    if (fromIndex < toIndex) toIndex -= 0;
    const overIndex = buckets
      .find((b) => b.id === activeBucketId)!
      .posts.findIndex((p) => p.id === overId);
    const insertAt = overIndex < 0 ? to.posts.length : overIndex > fromIndex ? overIndex : overIndex;
    // Rebuild from original same-list move using arrayMove on original ids
    const original = buckets.find((b) => b.id === activeBucketId)!;
    const ids = original.posts.map((p) => p.id);
    const oldIndex = ids.indexOf(activeId);
    const newIndex = ids.indexOf(overId);
    if (oldIndex < 0 || newIndex < 0) return null;
    const reorderedIds = arrayMove(ids, oldIndex, newIndex);
    const byId = new Map(original.posts.map((p) => [p.id, p]));
    return next.map((b) =>
      b.id === activeBucketId
        ? { ...b, posts: reorderedIds.map((id) => byId.get(id)!).filter(Boolean) }
        : b.id === from.id
          ? { ...b, posts: from.posts }
          : b,
    );
  }

  let insertIndex = to.posts.findIndex((p) => p.id === overId);
  if (insertIndex < 0) insertIndex = to.posts.length;
  to.posts.splice(insertIndex, 0, moved);
  return next;
}

/** Simpler same-list / cross-list using container maps */
export function moveBetweenContainers(
  containers: Record<string, string[]>,
  activeId: string,
  overId: string,
  findContainer: (id: string) => string | undefined,
): Record<string, string[]> | null {
  const activeContainer = findContainer(activeId);
  const overContainer = findContainer(overId) || (overId in containers ? overId : undefined);
  if (!activeContainer || !overContainer) return null;

  const activeItems = containers[activeContainer];
  const overItems = containers[overContainer];
  const activeIndex = activeItems.indexOf(activeId);
  if (activeIndex < 0) return null;

  if (activeContainer === overContainer) {
    const overIndex = overItems.indexOf(overId);
    if (overIndex < 0 || activeIndex === overIndex) return null;
    return {
      ...containers,
      [activeContainer]: arrayMove(activeItems, activeIndex, overIndex),
    };
  }

  const newActive = [...activeItems];
  newActive.splice(activeIndex, 1);
  const newOver = [...overItems];
  const overIndex = overItems.indexOf(overId);
  const insertAt = overIndex >= 0 ? overIndex : newOver.length;
  newOver.splice(insertAt, 0, activeId);
  return {
    ...containers,
    [activeContainer]: newActive,
    [overContainer]: newOver,
  };
}

export function placementsFromContainers(
  containers: Record<string, string[]>,
  nullKey = "all",
): PostPlacement[] {
  const out: PostPlacement[] = [];
  for (const [key, ids] of Object.entries(containers)) {
    const sectionId = key === nullKey || key === "default" ? null : key;
    ids.forEach((id, order) => out.push({ id, sectionId, order }));
  }
  return out;
}
