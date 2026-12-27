/** Infer MIME from filename when the store recorded octet-stream / empty. */

const IMAGE_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
};

const OFFICE_EXT: Record<string, string> = {
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function fileExt(name: string): string {
  const base = name.split(/[\\/]/).pop() || name;
  const dot = base.lastIndexOf(".");
  if (dot < 0) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function inferContentType(name: string, declared?: string | null): string {
  const given = (declared || "").trim();
  if (given && given !== "application/octet-stream") return given;
  const ext = fileExt(name);
  if (IMAGE_EXT[ext]) return IMAGE_EXT[ext];
  if (OFFICE_EXT[ext]) return OFFICE_EXT[ext];
  if (ext === "pdf") return "application/pdf";
  if (ext === "txt" || ext === "md") return "text/plain; charset=utf-8";
  if (ext === "csv") return "text/csv; charset=utf-8";
  if (ext === "json") return "application/json";
  if (ext === "zip") return "application/zip";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "mp4") return "video/mp4";
  if (ext === "webm") return "video/webm";
  if (ext === "wav") return "audio/wav";
  return given || "application/octet-stream";
}

export function isOfficeFile(type: string, name: string): boolean {
  const t = (type || "").toLowerCase();
  if (
    t.includes("wordprocessingml") ||
    t.includes("spreadsheetml") ||
    t.includes("presentationml") ||
    t.includes("msword") ||
    t.includes("ms-excel") ||
    t.includes("ms-powerpoint")
  ) {
    return true;
  }
  return fileExt(name) in OFFICE_EXT;
}

export function isTextPreviewFile(type: string, name: string): boolean {
  const t = (type || "").toLowerCase();
  if (t.startsWith("text/plain") || t === "text/csv" || t === "text/markdown") return true;
  const ext = fileExt(name);
  return ext === "txt" || ext === "csv" || ext === "md";
}

/** Microsoft Office web viewer. Needs a public https file URL. */
export function officeEmbedUrl(absoluteHttpsFileUrl: string): string | null {
  if (!absoluteHttpsFileUrl.startsWith("https://")) return null;
  return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(absoluteHttpsFileUrl)}`;
}
