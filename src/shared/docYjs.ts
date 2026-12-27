import type { DocBlock } from "./docBlocks";

/** TipTap JSON document shape (subset we persist). */
export type TipTapNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: TipTapNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
};

export type TipTapDoc = {
  type: "doc";
  content: TipTapNode[];
};

export const DOC_YJS_FRAGMENT = "default";

export function emptyTipTapDoc(): TipTapDoc {
  return { type: "doc", content: [{ type: "paragraph" }] };
}

function textNode(text: string): TipTapNode[] {
  if (!text) return [];
  return [{ type: "text", text }];
}

function para(text: string, type = "paragraph", attrs?: Record<string, unknown>): TipTapNode {
  const node: TipTapNode = { type, content: textNode(text) };
  if (attrs) node.attrs = attrs;
  if (!node.content?.length) delete node.content;
  return node;
}

/** One-shot migrate legacy blocks_json → TipTap JSON. */
export function blocksToTipTapDoc(blocks: DocBlock[]): TipTapDoc {
  const content: TipTapNode[] = [];
  let i = 0;
  while (i < blocks.length) {
    const block = blocks[i]!;
    if (block.type === "bullet" || block.type === "numbered" || block.type === "todo") {
      const listType =
        block.type === "bullet" ? "bulletList" : block.type === "numbered" ? "orderedList" : "taskList";
      const items: TipTapNode[] = [];
      while (i < blocks.length && blocks[i]!.type === block.type) {
        const item = blocks[i]!;
        const itemType = block.type === "todo" ? "taskItem" : "listItem";
        const itemNode: TipTapNode = {
          type: itemType,
          content: [para(item.text)],
        };
        if (block.type === "todo") itemNode.attrs = { checked: item.checked === true };
        items.push(itemNode);
        i += 1;
      }
      content.push({ type: listType, content: items });
      continue;
    }
    switch (block.type) {
      case "heading":
        content.push(para(block.text, "heading", { level: 1 }));
        break;
      case "heading2":
        content.push(para(block.text, "heading", { level: 2 }));
        break;
      case "heading3":
        content.push(para(block.text, "heading", { level: 3 }));
        break;
      case "quote":
        content.push({ type: "blockquote", content: [para(block.text)] });
        break;
      case "callout":
        content.push({ type: "callout", content: [para(block.text)] });
        break;
      case "toggle":
        content.push({
          type: "toggle",
          attrs: { open: block.checked !== false },
          content: [para(block.text)],
        });
        break;
      case "code":
        content.push({
          type: "codeBlock",
          content: textNode(block.text),
        });
        break;
      case "divider":
        content.push({ type: "horizontalRule" });
        break;
      case "image":
        content.push({
          type: "image",
          attrs: { src: block.url || "", alt: block.text || "" },
        });
        break;
      case "embed":
        content.push(para(block.url || block.text, "embed", { url: block.url || "" }));
        break;
      case "database":
        content.push({
          type: "databaseBlock",
          attrs: { databaseId: block.databaseId || "" },
        });
        break;
      case "page":
        content.push({
          type: "pageLink",
          attrs: { pageId: block.pageId || "", title: block.text || "" },
        });
        break;
      default:
        content.push(para(block.text));
    }
    i += 1;
  }
  if (content.length === 0) content.push({ type: "paragraph" });
  return { type: "doc", content };
}

export function tipTapDocToPlainText(doc: TipTapDoc | null | undefined): string {
  if (!doc?.content) return "";
  const parts: string[] = [];
  const walk = (nodes: TipTapNode[]) => {
    for (const node of nodes) {
      if (node.type === "text" && node.text) parts.push(node.text);
      if (node.content) walk(node.content);
      if (
        node.type === "paragraph" ||
        node.type === "heading" ||
        node.type === "listItem" ||
        node.type === "taskItem"
      ) {
        parts.push("\n");
      }
    }
  };
  walk(doc.content);
  return parts.join("").replace(/\n+/g, "\n").trim();
}

export function parseTipTapDoc(raw: unknown): TipTapDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  if (rec.type !== "doc" || !Array.isArray(rec.content)) return null;
  return raw as TipTapDoc;
}

export function normalizeTipTapDoc(raw: unknown): TipTapDoc | null {
  if (typeof raw === "string") {
    try {
      return parseTipTapDoc(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return parseTipTapDoc(raw);
}

/** Uint8Array ↔ base64 for D1 / WS JSON. */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
