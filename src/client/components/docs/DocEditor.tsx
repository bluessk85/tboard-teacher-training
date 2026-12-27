import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import { filterDocSlashCommands, type DocBlockType } from "@shared/docBlocks";
import {
  bytesToBase64,
  base64ToBytes,
  emptyTipTapDoc,
  type TipTapDoc,
} from "@shared/docYjs";
import { buildDocExtensions } from "./docExtensions";
import { DOC_DATE_MENTIONS, matchDocSuggest } from "./docSuggest";

type Props = {
  pageId: string;
  initialContent: TipTapDoc;
  yjsState?: string | null;
  editable: boolean;
  canWrite: boolean;
  userName?: string;
  /** When set, connect guest WS instead of owner admin WS. */
  sharedToken?: string;
  onContentJson?: (json: TipTapDoc) => void;
  onSlashCommand?: (
    type: DocBlockType,
  ) => void | Record<string, string> | Promise<void | Record<string, string>>;
  onAddComment?: (body: string, anchor: string) => void;
  comments?: { id: string; authorName: string; body: string }[];
  onResolveComment?: (id: string) => void;
  pages?: { id: string; title: string }[];
  onOpenPage?: (pageId: string) => void;
};

export function DocEditor({
  pageId,
  initialContent,
  yjsState,
  editable,
  canWrite,
  userName = "편집자",
  sharedToken,
  onContentJson,
  onSlashCommand,
  onAddComment,
  comments = [],
  onResolveComment,
  pages = [],
  onOpenPage,
}: Props) {
  const ydoc = useMemo(() => {
    const doc = new Y.Doc();
    if (yjsState) {
      try {
        Y.applyUpdate(doc, base64ToBytes(yjsState), "load");
      } catch {
        /* empty */
      }
    }
    return doc;
  }, [pageId, yjsState]);

  const awareness = useMemo(() => {
    const next = new Awareness(ydoc);
    next.setLocalStateField("user", { name: userName, color: "#2383e2" });
    return next;
  }, [ydoc, userName]);

  const hasRemote = Boolean(yjsState);
  const [slash, setSlash] = useState<{ query: string; top: number; left: number } | null>(null);
  const [suggest, setSuggest] = useState<{
    kind: "at" | "wiki";
    query: string;
    take: number;
    top: number;
    left: number;
  } | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [turnOpen, setTurnOpen] = useState(false);
  const [composer, setComposer] = useState<{
    top: number;
    left: number;
    anchor: string;
    body: string;
  } | null>(null);
  const openComposerRef = useRef<() => void>(() => {});
  const [gutter, setGutter] = useState<{ top: number; pos: number } | null>(null);
  const [formatBar, setFormatBar] = useState<{ top: number; left: number } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const slashRef = useRef(slash);
  const suggestRef = useRef(suggest);
  const menuIndexRef = useRef(0);
  const openPageRef = useRef(onOpenPage);
  const runSlashRef = useRef<(type: DocBlockType) => void>(() => {});
  const pickMentionRef = useRef<(item: { id: string; title: string }) => void>(() => {});
  const mentionItemsRef = useRef<{ id: string; title: string }[]>([]);
  const holdRef = useRef(false);
  const turnOpenRef = useRef(false);
  turnOpenRef.current = turnOpen;
  slashRef.current = slash;
  suggestRef.current = suggest;
  menuIndexRef.current = menuIndex;
  openPageRef.current = onOpenPage;

  useEffect(() => {
    if (!turnOpen) return;
    const close = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".docs-turn") || target?.closest(".docs-handle")) return;
      holdRef.current = false;
      setTurnOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      holdRef.current = false;
      setTurnOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [turnOpen]);

  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const name = encodeURIComponent(userName);
    const write = canWrite ? "1" : "0";
    const path = sharedToken
      ? `/api/docs/shared/${encodeURIComponent(sharedToken)}/ws?write=${write}&name=${name}`
      : `/api/admin/docs/${encodeURIComponent(pageId)}/ws?write=${write}&name=${name}`;
    const ws = new WebSocket(`${proto}://${location.host}${path}`);
    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === "remote" || origin === "load" || ws.readyState !== WebSocket.OPEN) return;
      if (!canWrite) return;
      ws.send(JSON.stringify({ type: "update", update: bytesToBase64(update) }));
    };
    ydoc.on("update", onDocUpdate);
    ws.onmessage = (event) => {
      if (typeof event.data !== "string" || event.data === "pong") return;
      let msg: { type?: string; update?: string };
      try {
        msg = JSON.parse(event.data) as { type?: string; update?: string };
      } catch {
        return;
      }
      if ((msg.type === "sync" || msg.type === "update") && msg.update) {
        try {
          Y.applyUpdate(ydoc, base64ToBytes(msg.update), "remote");
        } catch {
          /* ignore */
        }
        return;
      }
      if (msg.type === "awareness" && msg.update) {
        try {
          applyAwarenessUpdate(awareness, base64ToBytes(msg.update), "remote");
        } catch {
          /* ignore */
        }
      }
    };
    const onAwareness = (
      change: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      if (origin === "remote" || ws.readyState !== WebSocket.OPEN) return;
      const update = encodeAwarenessUpdate(awareness, [
        ...change.added,
        ...change.updated,
        ...change.removed,
      ]);
      ws.send(JSON.stringify({ type: "awareness", update: bytesToBase64(update) }));
    };
    awareness.on("update", onAwareness);
    const ping = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, 25000);
    return () => {
      window.clearInterval(ping);
      awareness.off("update", onAwareness);
      ydoc.off("update", onDocUpdate);
      ws.close();
    };
  }, [pageId, ydoc, awareness, canWrite, userName, sharedToken]);

  const editor = useEditor(
    {
      extensions: buildDocExtensions({
        ydoc,
        awareness,
        userName,
        editable,
        placeholder: "'/' 를 입력해 명령",
      }),
      enableInputRules: false,
      editable,
      content: hasRemote ? undefined : initialContent?.content?.length ? initialContent : emptyTipTapDoc(),
      onSelectionUpdate: ({ editor: ed }) => {
        const { from, to, empty } = ed.state.selection;
        if (empty || !editable) {
          setFormatBar(null);
          return;
        }
        const start = ed.view.coordsAtPos(from);
        const end = ed.view.coordsAtPos(to);
        setFormatBar({
          top: Math.min(start.top, end.top) - 42,
          left: (start.left + end.left) / 2,
        });
      },
      onUpdate: ({ editor: ed }) => {
        const json = ed.getJSON() as TipTapDoc;
        if (saveTimer.current) window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => onContentJson?.(json), 200);
        const { from } = ed.state.selection;
        const textBefore = ed.state.doc.textBetween(Math.max(0, from - 40), from, "\n", "\0");
        const match = /(?:^|\n)\/([^\n]*)$/.exec(textBefore);
        const found = matchDocSuggest(textBefore);
        if (match && editable && !found) {
          const coords = ed.view.coordsAtPos(from);
          const query = match[1] ?? "";
          setSlash((prev) => {
            if (!prev || prev.query !== query) setMenuIndex(0);
            return { query, top: coords.bottom + 6, left: coords.left };
          });
          setSuggest(null);
        } else if (found && editable) {
          const coords = ed.view.coordsAtPos(from);
          setSuggest((prev) => {
            if (!prev || prev.query !== found.query || prev.kind !== found.kind) setMenuIndex(0);
            return { ...found, top: coords.bottom + 6, left: coords.left };
          });
          setSlash(null);
        } else {
          setSlash(null);
          setSuggest(null);
          setMenuIndex(0);
        }
      },
      editorProps: {
        attributes: { class: "docs-tiptap" },
        handleClick: (_view, _pos, event) => {
          const target = event.target as HTMLElement | null;
          const pageIdHit = target?.closest?.("[data-page-id]")?.getAttribute("data-page-id");
          if (pageIdHit) {
            openPageRef.current?.(pageIdHit);
            return true;
          }
          return false;
        },
        handleKeyDown: (_view, event) => {
          const composing = (event as KeyboardEvent & { isComposing?: boolean }).isComposing;
          if (event.key === "Escape" && (slashRef.current || suggestRef.current)) {
            setSlash(null);
            setSuggest(null);
            setMenuIndex(0);
            return true;
          }
          const slashOpen = Boolean(slashRef.current);
          const suggestOpen = Boolean(suggestRef.current);
          if (!slashOpen && !suggestOpen) return false;
          const slashItems = slashOpen
            ? filterDocSlashCommands(slashRef.current?.query ?? "")
            : [];
          const mentionItems = suggestOpen ? mentionItemsRef.current : [];
          const items = slashOpen ? slashItems : mentionItems;
          if (items.length === 0) return false;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const delta = event.key === "ArrowDown" ? 1 : -1;
            setMenuIndex((index) => {
              const next = (index + delta + items.length) % items.length;
              menuIndexRef.current = next;
              return next;
            });
            return true;
          }
          if (event.key === "Enter" && !composing && !event.shiftKey) {
            event.preventDefault();
            const picked = items[menuIndexRef.current] ?? items[0];
            if (!picked) return false;
            if (slashOpen) void runSlashRef.current((picked as { type: DocBlockType }).type);
            else pickMentionRef.current(picked as { id: string; title: string });
            return true;
          }
          return false;
        },
      },
    },
    [pageId, ydoc, awareness, editable, hasRemote],
  );

  useEffect(() => {
    if (!editor) return;
    const store = editor.storage as unknown as {
      notionMarkdown: { onNewPage: (() => void) | null; onComment: (() => void) | null };
    };
    store.notionMarkdown.onNewPage = () => {
      void onSlashCommand?.("page");
    };
    store.notionMarkdown.onComment = () => openComposerRef.current();
  }, [editor, onSlashCommand]);

  async function runSlash(type: DocBlockType) {
    if (!editor) return;
    const { from } = editor.state.selection;
    const textBefore = editor.state.doc.textBetween(Math.max(0, from - 40), from, "\n", "\0");
    const match = /(?:^|\n)(\/[^\n]*)$/.exec(textBefore);
    if (match) {
      const start = from - match[1]!.length;
      editor.chain().focus().deleteRange({ from: start, to: from }).run();
    }
    setSlash(null);
    setMenuIndex(0);
    const attrs = onSlashCommand ? await onSlashCommand(type) : undefined;
    applySlashType(type, attrs || undefined);
  }
  runSlashRef.current = (type) => {
    void runSlash(type);
  };

  function applySlashType(type: DocBlockType, attrs?: Record<string, string>) {
    if (!editor) return;
    const chain = editor.chain().focus();
    switch (type) {
      case "heading":
        chain.setHeading({ level: 1 }).run();
        break;
      case "heading2":
        chain.setHeading({ level: 2 }).run();
        break;
      case "heading3":
        chain.setHeading({ level: 3 }).run();
        break;
      case "bullet":
        chain.toggleBulletList().run();
        break;
      case "numbered":
        chain.toggleOrderedList().run();
        break;
      case "todo":
        chain.toggleTaskList().run();
        break;
      case "quote":
        chain.toggleBlockquote().run();
        break;
      case "code":
        chain.toggleCodeBlock().run();
        break;
      case "divider":
        chain.setHorizontalRule().run();
        break;
      case "callout":
        chain.insertContent({ type: "callout", content: [{ type: "paragraph" }] }).run();
        break;
      case "toggle":
        chain
          .insertContent({
            type: "toggle",
            attrs: { open: true },
            content: [{ type: "paragraph" }],
          })
          .run();
        break;
      case "image": {
        const url = window.prompt("이미지 URL");
        if (url) chain.setImage({ src: url }).run();
        break;
      }
      case "embed": {
        const url = window.prompt("링크 URL");
        if (url) chain.insertContent({ type: "embed", attrs: { url } }).run();
        break;
      }
      case "database":
        if (attrs?.databaseId) {
          chain.insertContent({ type: "databaseBlock", attrs: { databaseId: attrs.databaseId } }).run();
        }
        break;
      case "page":
        if (attrs?.pageId) {
          chain
            .insertContent({
              type: "pageLink",
              attrs: { pageId: attrs.pageId, title: attrs.title || "하위 페이지" },
            })
            .run();
        }
        break;
      default:
        chain.setParagraph().run();
    }
  }

  function trackGutter(event: ReactMouseEvent) {
    if (!editor || !editable) return;
    const pos = editor.view.posAtCoords({ left: event.clientX + 48, top: event.clientY });
    if (!pos) {
      setGutter(null);
      return;
    }
    const $pos = editor.state.doc.resolve(pos.pos);
    if ($pos.depth < 1) return;
    const start = $pos.before(1);
    const coords = editor.view.coordsAtPos(start + 1);
    setGutter({ top: coords.top, pos: start });
  }

  function openComposer() {
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const quote = empty ? "" : editor.state.doc.textBetween(from, to, " ").trim();
    const anchor = quote ? crypto.randomUUID() : "";
    if (quote && anchor) editor.chain().focus().setMark("docComment", { id: anchor }).run();
    const coords = editor.view.coordsAtPos(from);
    setComposer({ top: coords.bottom + 8, left: coords.left, anchor, body: quote ? `“${quote}” ` : "" });
  }
  openComposerRef.current = openComposer;

  function addBlockBelow() {
    if (!editor || gutter == null) return;
    const node = editor.state.doc.nodeAt(gutter.pos);
    const at = gutter.pos + (node?.nodeSize ?? 1);
    editor.chain().focus().insertContentAt(at, { type: "paragraph" }).setTextSelection(at + 1).run();
    setGutter(null);
  }

  function startDrag(event: ReactMouseEvent) {
    if (!editor || gutter == null) return;
    event.preventDefault();
    holdRef.current = true;
    const origin = gutter.pos;
    const startX = event.clientX;
    const startY = event.clientY;
    let dragged = false;
    const onMove = (ev: globalThis.MouseEvent) => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) > 4) dragged = true;
    };
    const onUp = (ev: globalThis.MouseEvent) => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      holdRef.current = false;
      if (!dragged) {
        const next = !turnOpenRef.current;
        setTurnOpen(next);
        holdRef.current = next;
        return;
      }
      const hit = editor.view.posAtCoords({ left: ev.clientX, top: ev.clientY });
      if (!hit) return;
      const $pos = editor.state.doc.resolve(hit.pos);
      if ($pos.depth < 1) return;
      moveTopBlock(editor, origin, $pos.before(1));
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function turnInto(run: (ed: Editor) => void) {
    if (!editor || gutter == null) return;
    const inside = Math.min(gutter.pos + 1, editor.state.doc.content.size);
    editor.chain().focus().setTextSelection(inside).run();
    run(editor);
    setTurnOpen(false);
    holdRef.current = false;
  }

  function pickMention(item: { id: string; title: string }) {
    if (!editor || !suggest) return;
    const to = editor.state.selection.from;
    const from = Math.max(0, to - suggest.take);
    const pageIdAttr = item.id === "today" || item.id === "tomorrow" || item.id === "yesterday" ? "" : item.id;
    editor
      .chain()
      .focus()
      .deleteRange({ from, to })
      .insertContent([
        { type: "mention", attrs: { pageId: pageIdAttr, title: item.title } },
        { type: "text", text: " " },
      ])
      .run();
    setSuggest(null);
    setMenuIndex(0);
  }
  pickMentionRef.current = pickMention;

  const mentionItems = suggest
    ? [
        ...(suggest.kind === "at"
          ? DOC_DATE_MENTIONS.filter((item) => item.title.includes(suggest.query))
          : []),
        ...pages
          .filter((page) => !suggest.query || (page.title || "제목 없음").includes(suggest.query))
          .slice(0, 8)
          .map((page) => ({ id: page.id, title: page.title || "제목 없음" })),
      ]
    : [];
  mentionItemsRef.current = mentionItems;

  const menu = slash ? filterDocSlashCommands(slash.query) : [];
  const activeIndex = Math.min(menuIndex, Math.max(0, (slash ? menu.length : mentionItems.length) - 1));

  useEffect(() => {
    const selected = wrapRef.current?.querySelector(".docs-slash button.on");
    selected?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, slash, suggest]);

  return (
    <div
      className="docs-editor-wrap"
      ref={wrapRef}
      onMouseMove={trackGutter}
      onMouseLeave={() => {
        if (!holdRef.current && !turnOpen) setGutter(null);
      }}
    >
      {gutter && editable ? (
        <div
          className="docs-gutter"
          style={{
            top:
              gutter.top - (wrapRef.current?.getBoundingClientRect().top ?? gutter.top),
          }}
        >
          <button type="button" aria-label="아래에 블록 추가" onMouseDown={(e) => e.preventDefault()} onClick={addBlockBelow}>
            +
          </button>
          <button type="button" className="docs-handle" aria-label="블록 메뉴" onMouseDown={startDrag}>
            ⋮⋮
          </button>
          {turnOpen ? (
            <ul className="docs-turn">
              {BLOCK_TURNS.map((item) => (
                <li key={item.label}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => turnInto(item.run)}>
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {formatBar && editor ? (
        <div className="docs-format" style={{ top: formatBar.top, left: formatBar.left }}>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}>
            B
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}>
            <em>I</em>
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().toggleUnderline().run()}>
            U
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().toggleStrike().run()}>
            S
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().toggleCode().run()}>
            {"</>"}
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={openComposer}>
            댓글
          </button>
        </div>
      ) : null}
      <EditorContent editor={editor} />
      {composer ? (
        <form
          className="docs-comment-pop"
          style={{ top: composer.top, left: composer.left }}
          onSubmit={(event) => {
            event.preventDefault();
            const body = composer.body.trim();
            if (!body) return;
            onAddComment?.(body, composer.anchor);
            setComposer(null);
          }}
        >
          {comments.length > 0 ? (
            <ul>
              {comments.map((comment) => (
                <li key={comment.id}>
                  <strong>{comment.authorName}</strong> {comment.body}
                  {onResolveComment ? (
                    <button type="button" onClick={() => onResolveComment(comment.id)}>
                      해결
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <input
            autoFocus
            value={composer.body}
            placeholder="댓글"
            onChange={(event) => setComposer({ ...composer, body: event.target.value })}
          />
          <button type="submit">등록</button>
        </form>
      ) : null}
      {suggest && mentionItems.length > 0 ? (
        <ul className="docs-slash" role="listbox" aria-label="페이지 멘션" style={{ top: suggest.top, left: suggest.left, position: "fixed" }}>
          {mentionItems.map((item, index) => (
            <li key={item.id} role="option" aria-selected={index === activeIndex}>
              <button
                type="button"
                className={index === activeIndex ? "on" : undefined}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setMenuIndex(index)}
                onClick={() => pickMention(item)}
              >
                <strong>{item.title}</strong>
                <span>{suggest.kind === "wiki" ? "페이지 링크" : "멘션"}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {menu.length > 0 ? (
        <ul
          className="docs-slash"
          role="listbox"
          aria-label="블록 명령"
          style={{ top: slash!.top, left: slash!.left, position: "fixed" }}
        >
          {menu.map((command, index) => (
            <li key={command.type} role="option" aria-selected={index === activeIndex}>
              <button
                type="button"
                className={index === activeIndex ? "on" : undefined}
                data-icon={SLASH_ICON[command.type] ?? "¶"}
                onMouseEnter={() => setMenuIndex(index)}
                onClick={() => void runSlash(command.type)}
              >
                <strong>{command.label}</strong>
                <span>{command.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function moveTopBlock(editor: Editor, fromPos: number, toPos: number) {
  const node = editor.state.doc.nodeAt(fromPos);
  if (!node) return;
  const end = fromPos + node.nodeSize;
  if (toPos >= fromPos && toPos <= end) return;
  const copy = node.copy(node.content);
  const tr = editor.state.tr;
  if (toPos > fromPos) {
    tr.insert(toPos, copy);
    tr.delete(fromPos, end);
  } else {
    tr.delete(fromPos, end);
    tr.insert(toPos, copy);
  }
  editor.view.dispatch(tr.scrollIntoView());
}

const BLOCK_TURNS: { label: string; run: (ed: Editor) => void }[] = [
  { label: "본문", run: (ed) => void ed.chain().focus().setParagraph().run() },
  { label: "제목 1", run: (ed) => void ed.chain().focus().setHeading({ level: 1 }).run() },
  { label: "제목 2", run: (ed) => void ed.chain().focus().setHeading({ level: 2 }).run() },
  { label: "제목 3", run: (ed) => void ed.chain().focus().setHeading({ level: 3 }).run() },
  { label: "글머리", run: (ed) => void ed.chain().focus().toggleBulletList().run() },
  { label: "번호", run: (ed) => void ed.chain().focus().toggleOrderedList().run() },
  { label: "할 일", run: (ed) => void ed.chain().focus().toggleTaskList().run() },
  { label: "인용", run: (ed) => void ed.chain().focus().toggleBlockquote().run() },
  { label: "코드", run: (ed) => void ed.chain().focus().toggleCodeBlock().run() },
];

const SLASH_ICON: Partial<Record<DocBlockType, string>> = {
  paragraph: "¶",
  heading: "H1",
  heading2: "H2",
  heading3: "H3",
  bullet: "•",
  numbered: "1.",
  todo: "☑",
  toggle: "▸",
  quote: "❝",
  callout: "💡",
  code: "</>",
  divider: "—",
  database: "▦",
  image: "🖼",
  embed: "🔗",
  page: "📄",
};
