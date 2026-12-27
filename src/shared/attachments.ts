import type { Attachment } from "./types";

export const LINK_PREVIEW_TYPE = "application/x-link-preview";

export function isLinkAttachment(a: Attachment): boolean {
  return a.type === LINK_PREVIEW_TYPE || Boolean(a.preview?.url) || Boolean(a.url && !a.key);
}
