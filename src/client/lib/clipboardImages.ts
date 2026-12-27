/**
 * Clipboard / DataTransfer shape used for paste & drop image extraction.
 * Structural so Node check scripts can pass plain mocks.
 */
export type PasteData = {
  readonly files?: ArrayLike<File> | null;
  readonly items?: ArrayLike<{
    readonly kind: string;
    readonly type: string;
    getAsFile(): File | null;
  }> | null;
};

function ensurePasteName(file: File, index: number): File {
  if (file.name.trim()) return file;
  const subtype = file.type.split("/")[1]?.split(";")[0] || "png";
  const ext = subtype === "jpeg" ? "jpg" : subtype;
  return new File([file], `pasted-image-${index + 1}.${ext}`, {
    type: file.type,
    lastModified: file.lastModified,
  });
}

function pushImage(out: File[], file: File | null): void {
  if (!file || !file.type.startsWith("image/")) return;
  out.push(ensurePasteName(file, out.length));
}

/** All files from a drop payload. */
export function filesFromPasteData(data: PasteData | null | undefined): File[] {
  if (!data?.files?.length) return [];
  const out: File[] = [];
  for (let i = 0; i < data.files.length; i++) {
    const f = data.files[i];
    if (f) out.push(f);
  }
  return out;
}

/** Image files from a paste/drop payload (screenshots, copied images). */
export function imageFilesFromPasteData(data: PasteData | null | undefined): File[] {
  if (!data) return [];

  const fromFiles: File[] = [];
  if (data.files?.length) {
    for (let i = 0; i < data.files.length; i++) {
      pushImage(fromFiles, data.files[i] ?? null);
    }
    if (fromFiles.length) return fromFiles;
  }

  const fromItems: File[] = [];
  if (data.items?.length) {
    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      if (!item || item.kind !== "file" || !item.type.startsWith("image/")) continue;
      pushImage(fromItems, item.getAsFile());
    }
  }
  return fromItems;
}

/** True when focus is in a field where text paste should win over board-level paste. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined") return false;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}
