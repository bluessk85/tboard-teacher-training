import type { AiFeedbackDraft } from "@shared/aiTypes";

type Batch = {
  drafts: AiFeedbackDraft[];
  totalCount: number;
  remainingPostIds?: string[];
  missingPostIds?: string[];
};
type Progress = {
  drafts: AiFeedbackDraft[];
  total: number;
  outstanding: string[];
  unavailable: number;
};

/** Drain the requested IDs, with one bounded second pass for missing model outputs.
 * The number of requests depends on the actual target count, never on class size.
 */
export async function runFeedbackBatches(options: {
  request: (ids: string[] | undefined) => Promise<Batch>;
  onBatch: (progress: Progress) => void;
  signal: AbortSignal;
  initialIds?: string[];
  initialTotal?: number;
  initialUnavailable?: number;
}): Promise<Omit<Progress, "drafts">> {
  let pending = options.initialIds;
  let total = options.initialTotal ?? 0;
  let unavailable = options.initialUnavailable ?? 0;
  const missing = new Set<string>();
  const generated = new Set<string>();
  let retry = false;
  while (!options.signal.aborted && (pending === undefined || pending.length > 0)) {
    const result = await options.request(pending);
    if (options.signal.aborted) break;
    if (!total) total = result.totalCount;
    const next = [...new Set(result.remainingPostIds ?? [])];
    const omissions = [...new Set(result.missingPostIds ?? [])];
    const rows = result.drafts.filter(row => !generated.has(row.postId));
    const accounted = new Set([...next, ...omissions, ...result.drafts.map(row => row.postId)]);
    // A changed board can remove an ID from the selected scope; don't silently count it as complete.
    if (pending) {
      const requested = new Set(pending);
      if (next.length >= pending.length || [...accounted].some(id => !requested.has(id))) {
        throw new Error("피드백 처리 목록이 갱신되지 않았어요. 남은 글을 다시 시도해 주세요.");
      }
      unavailable += pending.filter(id => !accounted.has(id)).length;
    }
    for (const row of rows) generated.add(row.postId);
    for (const id of omissions) if (!generated.has(id)) missing.add(id);
    for (const row of rows) missing.delete(row.postId);
    pending = next;
    if (!pending.length && missing.size && !retry) {
      pending = [...missing];
      missing.clear();
      retry = true;
    }
    options.onBatch({ drafts: rows, total, outstanding: [...new Set([...pending, ...missing])], unavailable });
  }
  return { total, outstanding: [...new Set([...(pending ?? []), ...missing])], unavailable };
}

type ApplyItem = { postId: string; comment: string };

/** Apply only reviewed selections, acknowledging each small batch independently.
 * Never automatically retry a write whose receipt may have been lost.
 */
export async function applyFeedbackBatches(
  items: ApplyItem[],
  request: (batch: ApplyItem[]) => Promise<{ comments: { postId: string }[] }>,
  onApplied: (postIds: string[]) => void,
): Promise<number> {
  let count = 0;
  for (let i = 0; i < items.length; i += 5) {
    const batch = items.slice(i, i + 5);
    const reply = await request(batch);
    const sent = new Set(batch.map(item => item.postId));
    const ids = [...new Set(reply.comments.map(comment => comment.postId).filter(id => sent.has(id)))];
    count += ids.length;
    onApplied(ids);
  }
  return count;
}
