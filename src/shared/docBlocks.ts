export const DOC_BLOCK_TYPES = [
  "paragraph",
  "heading",
  "heading2",
  "heading3",
  "bullet",
  "numbered",
  "todo",
  "toggle",
  "quote",
  "callout",
  "code",
  "divider",
  "database",
  "image",
  "embed",
  "page",
] as const;

export type DocBlockType = (typeof DOC_BLOCK_TYPES)[number];

export type DocBlock = {
  id: string;
  type: DocBlockType;
  text: string;
  /** todo: done · toggle: open */
  checked?: boolean;
  /** database block */
  databaseId?: string;
  /** image / embed URL */
  url?: string;
  /** child page block */
  pageId?: string;
};

export type DocSlashCommand = {
  type: DocBlockType;
  label: string;
  hint: string;
  keys?: string[];
};

export const DOC_SLASH_COMMANDS: DocSlashCommand[] = [
  { type: "paragraph", label: "본문", hint: "일반 글", keys: ["text", "글"] },
  { type: "heading", label: "제목 1", hint: "큰 제목", keys: ["h1", "heading"] },
  { type: "heading2", label: "제목 2", hint: "중간 제목", keys: ["h2"] },
  { type: "heading3", label: "제목 3", hint: "작은 제목", keys: ["h3"] },
  { type: "bullet", label: "글머리 기호", hint: "점 목록", keys: ["ul", "목록"] },
  { type: "numbered", label: "번호 매기기", hint: "숫자 목록", keys: ["ol", "번호"] },
  { type: "todo", label: "할 일", hint: "체크박스", keys: ["task", "체크"] },
  { type: "toggle", label: "토글", hint: "접기 · 펼치기", keys: ["접기"] },
  { type: "quote", label: "인용", hint: "인용문", keys: ["blockquote"] },
  { type: "callout", label: "콜아웃", hint: "강조 상자", keys: ["알림", "tip"] },
  { type: "code", label: "코드", hint: "고정폭 글꼴", keys: ["code"] },
  { type: "divider", label: "구분선", hint: "가로줄", keys: ["hr", "선"] },
  { type: "database", label: "데이터베이스", hint: "표로 정리", keys: ["table", "db", "표"] },
  { type: "image", label: "이미지", hint: "사진 URL", keys: ["img", "사진"] },
  { type: "embed", label: "임베드", hint: "링크 미리보기", keys: ["bookmark", "url"] },
  { type: "page", label: "페이지", hint: "하위 페이지", keys: ["page", "하위"] },
];

const TYPES = new Set<string>(DOC_BLOCK_TYPES);
const MAX_BLOCKS = 200;
const MAX_TEXT = 8000;
const MAX_ID = 40;
const MAX_URL = 2000;

export function emptyDocBlocks(id: string): DocBlock[] {
  return [{ id, type: "paragraph", text: "" }];
}

export function isListBlock(type: DocBlockType): boolean {
  return type === "bullet" || type === "numbered" || type === "todo";
}

/** Split block text at caret for Enter → new block. */
export function splitDocBlockAtCaret(text: string, caret: number): { before: string; after: string } {
  const at = Math.max(0, Math.min(caret, text.length));
  return { before: text.slice(0, at), after: text.slice(at) };
}

export function applyDocBlockType(
  block: DocBlock,
  type: DocBlockType,
  extras?: { databaseId?: string; url?: string; pageId?: string },
): DocBlock {
  return {
    id: block.id,
    type,
    text: "",
    checked: type === "todo" ? false : type === "toggle" ? true : undefined,
    databaseId: type === "database" ? extras?.databaseId : undefined,
    url: type === "image" || type === "embed" ? extras?.url ?? "" : undefined,
    pageId: type === "page" ? extras?.pageId : undefined,
  };
}

export function filterDocSlashCommands(query: string): DocSlashCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return DOC_SLASH_COMMANDS;
  return DOC_SLASH_COMMANDS.filter((command) => {
    const bag = [command.label, command.hint, command.type, ...(command.keys ?? [])]
      .join(" ")
      .toLowerCase();
    return bag.includes(q);
  });
}

/** null when the payload is not a block list we can store. */
export function normalizeDocBlocks(input: unknown): DocBlock[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_BLOCKS) return null;
  const out: DocBlock[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.type !== "string" || !TYPES.has(rec.type)) return null;
    if (typeof rec.id !== "string" || rec.id.length === 0 || rec.id.length > MAX_ID) return null;
    if (typeof rec.text !== "string") return null;
    const type = rec.type as DocBlockType;
    const block: DocBlock = { id: rec.id, type, text: rec.text.slice(0, MAX_TEXT) };
    if (type === "todo" || type === "toggle") block.checked = rec.checked === true;
    if (type === "database") {
      if (typeof rec.databaseId !== "string" || !rec.databaseId || rec.databaseId.length > MAX_ID) {
        return null;
      }
      block.databaseId = rec.databaseId;
    }
    if (type === "image" || type === "embed") {
      if (typeof rec.url !== "string" || rec.url.length > MAX_URL) return null;
      block.url = rec.url;
    }
    if (type === "page") {
      if (typeof rec.pageId !== "string" || !rec.pageId || rec.pageId.length > MAX_ID) return null;
      block.pageId = rec.pageId;
    }
    out.push(block);
  }
  return out;
}
