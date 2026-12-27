import { Mark, Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { DatabaseBlockView } from "./DatabaseBlockView";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Underline from "@tiptap/extension-underline";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import Typography from "@tiptap/extension-typography";
import type { Doc } from "yjs";
import type { Awareness } from "y-protocols/awareness";
import { NotionMarkdown } from "./notionMarkdown";

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML: () => [{ tag: 'div[data-type="callout"]' }],
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "callout", class: "docs-callout-node" }), 0];
  },
});

export const Toggle = Node.create({
  name: "toggle",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return { open: { default: true } };
  },
  parseHTML: () => [{ tag: 'div[data-type="toggle"]' }],
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "toggle", class: "docs-toggle-node" }), 0];
  },
});

export const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  addAttributes() {
    return { url: { default: "" } };
  },
  parseHTML: () => [{ tag: 'div[data-type="embed"]' }],
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "embed", class: "docs-embed-node" }),
      HTMLAttributes.url || "임베드",
    ];
  },
});

export const DatabaseBlock = Node.create({
  name: "databaseBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return { databaseId: { default: "" } };
  },
  parseHTML: () => [{ tag: 'div[data-type="databaseBlock"]' }],
  addNodeView() {
    return ReactNodeViewRenderer(DatabaseBlockView);
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "databaseBlock",
        "data-database-id": HTMLAttributes.databaseId,
        class: "docs-db-node",
      }),
      "데이터베이스",
    ];
  },
});

export const PageLink = Node.create({
  name: "pageLink",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      pageId: { default: "" },
      title: { default: "" },
    };
  },
  parseHTML: () => [{ tag: 'div[data-type="pageLink"]' }],
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-type": "pageLink",
        "data-page-id": HTMLAttributes.pageId,
        class: "docs-page-node",
      }),
      HTMLAttributes.title || "하위 페이지",
    ];
  },
});

export const Mention = Node.create({
  name: "mention",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes() {
    return {
      pageId: { default: "" },
      title: { default: "" },
    };
  },
  parseHTML: () => [{ tag: "span[data-mention]" }],
  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-mention": "",
        "data-page-id": HTMLAttributes.pageId,
        class: "docs-mention",
      }),
      HTMLAttributes.title || "페이지",
    ];
  },
});

export const DocComment = Mark.create({
  name: "docComment",
  addAttributes() {
    return { id: { default: null } };
  },
  parseHTML: () => [{ tag: "span[data-comment]" }],
  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-comment": HTMLAttributes.id,
        class: "docs-comment-mark",
      }),
      0,
    ];
  },
});

export function buildDocExtensions(opts: {
  ydoc?: Doc | null;
  awareness?: Awareness | null;
  userName?: string;
  placeholder?: string;
  editable?: boolean;
}) {
  const base: any[] = [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      trailingNode: false,
      codeBlock: { HTMLAttributes: { class: "docs-code-node" } },
      ...(opts.ydoc ? { undoRedo: false } : {}),
    }),
    Placeholder.configure({
      placeholder: opts.placeholder ?? "글을 쓰거나 / 로 명령",
      showOnlyCurrent: true,
      includeChildren: true,
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Link.configure({ openOnClick: false }),
    Image.configure({ inline: false }),
    Underline,
    Typography,
    NotionMarkdown,
    Callout,
    Toggle,
    Embed,
    DatabaseBlock,
    PageLink,
    Mention,
    DocComment,
  ];
  if (opts.ydoc) {
    base.push(Collaboration.configure({ document: opts.ydoc }));
    if (opts.awareness) {
      base.push(
        CollaborationCaret.configure({
          provider: { awareness: opts.awareness },
          user: {
            name: opts.userName || "편집자",
            color: "#0f766e",
          },
        }),
      );
    }
  }
  return base;
}
