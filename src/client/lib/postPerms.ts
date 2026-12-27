/** Browser cookie set by the Worker (`tboard_author_key`). */
export function getLocalAuthorKey(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|; )tboard_author_key=([^;]*)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function isPostMine(post: { authorKey?: string | null; mine?: boolean }): boolean {
  if (post.mine === true) return true;
  const mine = getLocalAuthorKey();
  if (!mine || !post.authorKey) return false;
  return post.authorKey === mine;
}

/** Edit / move / delete: board owner or the post author. */
export function canManagePost(
  post: { authorKey?: string | null },
  opts: { isOwner: boolean; canWrite: boolean },
): boolean {
  if (opts.isOwner) return true;
  if (!opts.canWrite) return false;
  return isPostMine(post);
}
