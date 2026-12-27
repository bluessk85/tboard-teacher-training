/** Owner can manage any post; guests may manage only posts they authored. */
export function canManagePostRow(opts: {
  isOwner: boolean;
  viewerAuthorKey: string;
  postAuthorKey: string | null | undefined;
}): boolean {
  if (opts.isOwner) return true;
  if (!opts.postAuthorKey) return false;
  return opts.postAuthorKey === opts.viewerAuthorKey;
}
