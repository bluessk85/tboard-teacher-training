/** MIME types that the media endpoint may serve inline, never inferred from filenames. */
type InlineMediaKind = "image" | "video" | "audio" | "pdf";

const INLINE_MEDIA_TYPES: Readonly<Record<string, InlineMediaKind>> = {
  "image/jpeg": "image", "image/png": "image", "image/gif": "image",
  "image/webp": "image", "image/avif": "image", "image/bmp": "image",
  "video/mp4": "video", "video/webm": "video", "video/ogg": "video", "video/quicktime": "video",
  "audio/mpeg": "audio", "audio/mp4": "audio", "audio/webm": "audio",
  "audio/ogg": "audio", "audio/wav": "audio", "audio/x-wav": "audio",
  "application/pdf": "pdf",
};

export function inlineMediaKind(contentType: string): InlineMediaKind | null {
  const type = contentType.split(";")[0].trim().toLowerCase();
  return Object.hasOwn(INLINE_MEDIA_TYPES, type)
    ? INLINE_MEDIA_TYPES[type]
    : null;
}
