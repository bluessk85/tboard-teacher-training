import { Extension, isMacOS } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/core";

type NotionStore = {
  onNewPage: null | (() => void);
  onComment: null | (() => void);
};

function notionStore(editor: Editor): NotionStore {
  return (editor.storage as unknown as { notionMarkdown: NotionStore }).notionMarkdown;
}

export type NotionShortcut =
  | { kind: "heading"; level: number }
  | { kind: "bullet" }
  | { kind: "ordered" }
  | { kind: "todo"; checked: boolean }
  | { kind: "quote" }
  | { kind: "hr" }
  | { kind: "code" }
  | { kind: "callout" }
  | { kind: "toggle" }
  | { kind: "bold"; lead: string; inner: string }
  | { kind: "italic"; lead: string; inner: string }
  | { kind: "strike"; lead: string; inner: string }
  | { kind: "codeMark"; lead: string; inner: string };

/** What `# `, `- `, `[] `, `**bold**` should become. Null when it is plain text. */
export function matchNotionShortcut(textBefore: string): { full: string; shortcut: NotionShortcut } | null {
  const rules: [RegExp, (m: RegExpMatchArray) => NotionShortcut][] = [
    [/^(#{1,6})\s$/, (m) => ({ kind: "heading", level: Math.min(m[1]!.length, 3) })],
    [/^\s*[-*+]\s$/, () => ({ kind: "bullet" })],
    [/^(?:\d+|[a-z]|[ivxlcdm]+)\.\s$/i, () => ({ kind: "ordered" })],
    [/^\s*\[(x|X| )\]\s$/, (m) => ({ kind: "todo", checked: m[1]!.toLowerCase() === "x" })],
    [/^\s*\[\]\s$/, () => ({ kind: "todo", checked: false })],
    [/^>\s$/, () => ({ kind: "toggle" })],
    [/^["“”]\s$/, () => ({ kind: "quote" })],
    [/^(?:---|\*\*\*|___)$/, () => ({ kind: "hr" })],
    [/^```[a-zA-Z0-9]*$/, () => ({ kind: "code" })],
    [/(^|\s)\*\*([^*]+)\*\*$/, (m) => ({ kind: "bold", lead: m[1]!, inner: m[2]! })],
    [/(^|\s)__([^_]+)__$/, (m) => ({ kind: "bold", lead: m[1]!, inner: m[2]! })],
    [/(^|\s)~~([^~]+)~~$/, (m) => ({ kind: "strike", lead: m[1]!, inner: m[2]! })],
    [/(^|\s)~([^~\s]+)~$/, (m) => ({ kind: "strike", lead: m[1]!, inner: m[2]! })],
    [/(^|\s)`([^`]+)`$/, (m) => ({ kind: "codeMark", lead: m[1]!, inner: m[2]! })],
    [/(^|\s)\*([^*]+)\*$/, (m) => ({ kind: "italic", lead: m[1]!, inner: m[2]! })],
    [/(^|\s)_([^_]+)_$/, (m) => ({ kind: "italic", lead: m[1]!, inner: m[2]! })],
  ];
  for (const [find, build] of rules) {
    const match = find.exec(textBefore);
    if (!match) continue;
    return { full: match[0], shortcut: build(match) };
  }
  return null;
}

/**
 * One transaction for markdown shortcuts.
 * TipTap's built-in input rules dispatch twice; Yjs Collaboration rewrites the
 * first dispatch, then the conversion is dropped. So those shortcuts never stick.
 */
export const NotionMarkdown = Extension.create({
  name: "notionMarkdown",

  addStorage() {
    return {
      onNewPage: null as null | (() => void),
      onComment: null as null | (() => void),
    };
  },

  addKeyboardShortcuts() {
    const editor = this.editor;
    const turnInto: Record<string, () => boolean> = {
      "0": () => editor.commands.setParagraph(),
      "1": () => setHeading(editor, 1),
      "2": () => setHeading(editor, 2),
      "3": () => setHeading(editor, 3),
      "4": () => ensure(editor, "taskItem", () => editor.commands.toggleTaskList()),
      "5": () => ensure(editor, "bulletList", () => editor.commands.toggleBulletList()),
      "6": () => ensure(editor, "orderedList", () => editor.commands.toggleOrderedList()),
      "7": () => ensure(editor, "toggle", () => insertToggle(editor)),
      "8": () => ensure(editor, "codeBlock", () => editor.commands.toggleCodeBlock()),
      "9": () => {
        notionStore(editor).onNewPage?.();
        return true;
      },
    };
    // Notion: Mac is Cmd+Option+0–9, Windows/Linux is Ctrl+Shift+0–9.
    const prefix = isMacOS() ? "Mod-Alt-" : "Mod-Shift-";
    const turnKeys = Object.fromEntries(
      Object.entries(turnInto).map(([digit, run]) => [prefix + digit, run]),
    );
    return {
      ...turnKeys,
      "Mod-b": () => editor.commands.toggleBold(),
      "Mod-i": () => editor.commands.toggleItalic(),
      "Mod-u": () => editor.commands.toggleUnderline(),
      "Mod-Shift-s": () => editor.commands.toggleStrike(),
      "Mod-e": () => editor.commands.toggleCode(),
      "Mod-k": () => {
        if (editor.state.selection.empty) return false;
        const prev = editor.getAttributes("link").href as string | undefined;
        const url = window.prompt("링크 URL", prev || "https://");
        if (url === null) return true;
        if (!url.trim()) return editor.commands.unsetLink();
        return editor.commands.setLink({ href: url.trim() });
      },
      "Mod-d": () => duplicateCurrentBlock(editor),
      "Mod-Shift-ArrowUp": () => moveCurrentBlock(editor, -1),
      "Mod-Shift-ArrowDown": () => moveCurrentBlock(editor, 1),
      "Mod-Enter": () => modifyCurrentBlock(editor),
      "Mod-Shift-m": () => {
        notionStore(editor).onComment?.();
        return true;
      },
      "Mod-/": () => editor.commands.insertContent("/"),
      "Shift-Enter": () => editor.commands.setHardBreak(),
      Enter: () => exitAfter(editor, "toggle") || exitAfter(editor, "blockquote"),
      Tab: () => {
        if (editor.isActive("taskItem")) return editor.commands.sinkListItem("taskItem");
        if (editor.isActive("listItem")) return editor.commands.sinkListItem("listItem");
        return false;
      },
      "Shift-Tab": () => {
        if (editor.isActive("taskItem")) return editor.commands.liftListItem("taskItem");
        if (editor.isActive("listItem")) return editor.commands.liftListItem("listItem");
        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const apply = (view: EditorView, from: number, to: number, text: string) =>
      applyNotionShortcut(editor, view, from, to, text);
    return [
      new Plugin({
        key: new PluginKey("notionMarkdown"),
        props: {
          handleTextInput(view, from, to, text) {
            return apply(view, from, to, text);
          },
          handleKeyDown(view, event) {
            if (event.key !== "Enter" || event.shiftKey || view.composing) return false;
            const { $from } = view.state.selection;
            if (!$from.parent.isTextblock) return false;
            const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
            if (!/^(?:---|\*\*\*|___|```[a-zA-Z0-9]*)$/.test(before)) return false;
            return apply(view, $from.pos, $from.pos, "");
          },
          handleDOMEvents: {
            compositionend: (view) => {
              window.setTimeout(() => {
                const { $from } = view.state.selection;
                if (!$from.parent.isTextblock) return;
                apply(view, $from.pos, $from.pos, "");
              }, 0);
              return false;
            },
          },
          handlePaste(view, event) {
            const text = event.clipboardData?.getData("text/plain");
            const html = event.clipboardData?.getData("text/html");
            if (!text || (html && html.includes("<"))) return false;
            const href = text.trim();
            if (!view.state.selection.empty && /^https?:\/\/\S+$/.test(href)) {
              const link = view.state.schema.marks.link;
              if (!link) return false;
              event.preventDefault();
              const { from, to } = view.state.selection;
              view.dispatch(view.state.tr.addMark(from, to, link.create({ href })));
              return true;
            }
            if (!/^(#{1,6}\s|[-*+]\s|\d+\.\s|[a-z]\.\s|>\s|["“”]\s|```|\[[ xX]?\]\s|---$)/im.test(text))
              return false;
            const json = markdownPasteJson(text);
            if (!json.length) return false;
            event.preventDefault();
            editor.commands.insertContent(json);
            return true;
          },
        },
      }),
    ];
  },
});

function setHeading(editor: Editor, level: 1 | 2 | 3): boolean {
  if (editor.isActive("heading", { level })) return true;
  return editor.commands.setHeading({ level });
}

function ensure(editor: Editor, name: string, run: () => boolean): boolean {
  if (editor.isActive(name)) return true;
  return run();
}

function insertToggle(editor: Editor): boolean {
  return editor.commands.insertContent({
    type: "toggle",
    attrs: { open: true },
    content: [{ type: "paragraph" }],
  });
}

function topBlock(state: EditorState): { from: number; to: number; node: PMNode } | null {
  const { $from } = state.selection;
  if ($from.depth < 1) return null;
  const from = $from.before(1);
  const node = state.doc.nodeAt(from);
  if (!node) return null;
  return { from, to: from + node.nodeSize, node };
}

function moveCurrentBlock(editor: Editor, dir: -1 | 1): boolean {
  const range = topBlock(editor.state);
  if (!range) return false;
  const index = editor.state.doc.resolve(range.from).index(0);
  const next = index + dir;
  if (next < 0 || next >= editor.state.doc.childCount) return false;
  const tr = editor.state.tr;
  if (dir < 0) {
    let dest = 0;
    for (let i = 0; i < next; i++) dest += editor.state.doc.child(i).nodeSize;
    tr.delete(range.from, range.to);
    tr.insert(dest, range.node.copy(range.node.content));
  } else {
    tr.insert(range.to + editor.state.doc.child(next).nodeSize, range.node.copy(range.node.content));
    tr.delete(range.from, range.to);
  }
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

function duplicateCurrentBlock(editor: Editor): boolean {
  const range = topBlock(editor.state);
  if (!range) return false;
  editor.view.dispatch(
    editor.state.tr.insert(range.to, range.node.copy(range.node.content)).scrollIntoView(),
  );
  return true;
}

function exitAfter(editor: Editor, name: string): boolean {
  if (!editor.isActive(name)) return false;
  const { $from, empty } = editor.state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parentOffset !== $from.parent.content.size) return false;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.name !== name) depth -= 1;
  if (depth < 1) return false;
  const after = $from.after(depth);
  return editor.chain().insertContentAt(after, { type: "paragraph" }).setTextSelection(after + 1).run();
}

function modifyCurrentBlock(editor: Editor): boolean {
  if (editor.isActive("taskItem")) {
    return editor.commands.updateAttributes("taskItem", {
      checked: !editor.getAttributes("taskItem").checked,
    });
  }
  if (editor.isActive("toggle")) {
    return editor.commands.updateAttributes("toggle", {
      open: editor.getAttributes("toggle").open === false,
    });
  }
  return editor.commands.exitCode();
}

function applyNotionShortcut(
  editor: Editor,
  view: EditorView,
  from: number,
  to: number,
  text: string,
): boolean {
  if (view.composing && text !== "") return false;
  const $from = view.state.doc.resolve(from);
  if ($from.parent.type.spec.code) return false;
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc") + text;
  const found = matchNotionShortcut(textBefore);
  if (!found) return false;
  const start = from - (found.full.length - text.length);
  if (start < 0) return false;
  const shortcut = found.shortcut;
  const blockKind =
    shortcut.kind !== "bold" &&
    shortcut.kind !== "italic" &&
    shortcut.kind !== "strike" &&
    shortcut.kind !== "codeMark";
  if (blockKind && $from.depth !== 1) return false;
  const blockFrom = $from.before();
  const blockTo = $from.after();
  const kept = $from.parent.content.cut(0, Math.max(0, $from.parentOffset - (found.full.length - text.length)));
  if (shortcut.kind !== "bold" && shortcut.kind !== "italic" && shortcut.kind !== "strike" && shortcut.kind !== "codeMark") {
    const nodes = view.state.schema.nodes;
    const inner = nodes.paragraph?.create(null, kept);
    let next = inner;
    if (shortcut.kind === "heading" && nodes.heading) next = nodes.heading.create({ level: shortcut.level }, kept);
    else if (shortcut.kind === "bullet" && nodes.bulletList && nodes.listItem && inner) {
      next = nodes.bulletList.create(null, nodes.listItem.create(null, inner));
    } else if (shortcut.kind === "ordered" && nodes.orderedList && nodes.listItem && inner) {
      next = nodes.orderedList.create(null, nodes.listItem.create(null, inner));
    } else if (shortcut.kind === "todo" && nodes.taskList && nodes.taskItem && inner) {
      next = nodes.taskList.create(null, nodes.taskItem.create({ checked: shortcut.checked }, inner));
    } else if (shortcut.kind === "quote" && nodes.blockquote && inner) {
      next = nodes.blockquote.create(null, inner);
    } else if (shortcut.kind === "hr" && nodes.horizontalRule) next = nodes.horizontalRule.create();
    else if (shortcut.kind === "code" && nodes.codeBlock) next = nodes.codeBlock.create(null, kept);
    else if (shortcut.kind === "toggle" && nodes.toggle && inner) {
      next = nodes.toggle.create({ open: true }, inner);
    } else if (shortcut.kind === "callout" && nodes.callout && inner) {
      next = nodes.callout.create(null, inner);
    }
    if (!next) return false;
    const tr = view.state.tr.replaceWith(blockFrom, blockTo, next);
    const near = Math.min(blockFrom + 1, tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(near)));
    view.dispatch(tr.scrollIntoView());
    return true;
  }
  const tr = view.state.tr.delete(start, to);
  if (
    shortcut.kind === "bold" ||
    shortcut.kind === "italic" ||
    shortcut.kind === "strike" ||
    shortcut.kind === "codeMark"
  ) {
    const mark =
      shortcut.kind === "bold"
        ? "bold"
        : shortcut.kind === "italic"
          ? "italic"
          : shortcut.kind === "strike"
            ? "strike"
            : "code";
    const lead = shortcut.lead;
    const inner = shortcut.inner;
    const at = tr.mapping.map(start);
    if (lead) tr.insertText(lead, at);
    const textAt = at + lead.length;
    tr.insertText(inner, textAt);
    const markType = view.state.schema.marks[mark];
    if (markType) tr.addMark(textAt, textAt + inner.length, markType.create());
    tr.setSelection(TextSelection.create(tr.doc, textAt + inner.length));
    view.dispatch(tr.scrollIntoView());
    return true;
  }
  return false;
}

function markdownPasteJson(text: string): object[] {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => {
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        return {
          type: "heading",
          attrs: { level: Math.min(heading[1]!.length, 3) },
          content: heading[2] ? [{ type: "text", text: heading[2] }] : undefined,
        };
      }
      const todo = /^\s*\[([ xX])\]\s+(.*)$/.exec(line);
      if (todo) {
        return {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: todo[1]!.toLowerCase() === "x" },
              content: [
                {
                  type: "paragraph",
                  content: todo[2] ? [{ type: "text", text: todo[2] }] : undefined,
                },
              ],
            },
          ],
        };
      }
      const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
      if (bullet) {
        return {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: bullet[1] ? [{ type: "text", text: bullet[1] }] : undefined,
                },
              ],
            },
          ],
        };
      }
      const ordered = /^\s*(?:\d+|[a-z]|[ivxlcdm]+)\.\s+(.*)$/i.exec(line);
      if (ordered) {
        return {
          type: "orderedList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: ordered[1] ? [{ type: "text", text: ordered[1] }] : undefined,
                },
              ],
            },
          ],
        };
      }
      const toggle = /^>\s?(.*)$/.exec(line);
      if (toggle) {
        return {
          type: "toggle",
          attrs: { open: true },
          content: [
            {
              type: "paragraph",
              content: toggle[1] ? [{ type: "text", text: toggle[1] }] : undefined,
            },
          ],
        };
      }
      const quote = /^["“”]\s?(.*)$/.exec(line);
      if (quote) {
        return {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: quote[1] ? [{ type: "text", text: quote[1] }] : undefined,
            },
          ],
        };
      }
      if (/^(?:---|\*\*\*|___)$/.test(line.trim())) return { type: "horizontalRule" };
      return {
        type: "paragraph",
        content: line ? [{ type: "text", text: line }] : undefined,
      };
    });
}
