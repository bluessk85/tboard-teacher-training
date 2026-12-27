import { Extension, Mark, Node } from "@tiptap/core";
import { Fragment, Slice, type DOMOutputSpec, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { parseDocxTableRows } from "@shared/officeDocxTable";

const Paragraph = Node.create({
  name: "paragraph",
  priority: 1000,
  group: "block",
  content: "inline*",
  addAttributes() {
    return {
      sourceId: { default: null, rendered: false, keepOnSplit: false },
      align: { default: null, rendered: false },
    };
  },
  parseHTML: () => [{ tag: "p" }],
  renderHTML({ node }) {
    const align = node.attrs.align === "both" ? "justify" : node.attrs.align;
    return ["p", align ? { style: `text-align:${align}` } : {}, 0];
  },
});

const SourceRun = Mark.create({
  name: "sourceRun",
  addAttributes() {
    return { id: { default: null }, size: { default: null }, color: { default: null } };
  },
  renderHTML({ mark }) {
    const { size, color } = mark.attrs;
    const style = (size ? `font-size:${size}pt;` : "") + (color ? `color:${color};` : "");
    return ["span", style ? { style } : {}, 0];
  },
});

const LockedDocx = Node.create({
  name: "lockedDocx",
  group: "block",
  atom: true,
  selectable: false,
  addAttributes() {
    return { sourceId: { default: null, rendered: false }, label: { default: "", rendered: false } };
  },
  renderHTML({ node }) {
    return ["div", { class: "web-office-locked", contenteditable: "false", role: "note" }, `${node.attrs.label} · 원본 보존 (웹 편집 불가)`];
  },
});

// Imported tables remain protected. This atom represents newly created text tables only.
const DocxTable = Node.create({
  name: "docxTable",
  group: "block",
  atom: true,
  addAttributes() {
    return { rows: { default: [], rendered: false } };
  },
  renderHTML({ node }): DOMOutputSpec {
    const rows = parseDocxTableRows(node.attrs.rows);
    return ["table", { contenteditable: "false", "aria-label": "새 표", class: "web-office-new-table" },
      ["tbody", ...rows.map((row): DOMOutputSpec => ["tr", ...row.map((cell): DOMOutputSpec => ["td", cell])])]];
  },
});

const lockedIds = (doc: ProseMirrorNode) => {
  const ids: number[] = [];
  doc.forEach((node) => { if (node.type.name === "lockedDocx") ids.push(node.attrs.sourceId); });
  return ids.join(",");
};

const PreserveBlocks = Extension.create({
  name: "preserveDocxBlocks",
  addProseMirrorPlugins() {
    return [new Plugin({
      filterTransaction(tr, state) {
        return !tr.docChanged || lockedIds(tr.doc) === lockedIds(state.doc);
      },
      props: {
        handlePaste(view, event) {
          event.preventDefault();
          // Never accept web markup, links, styles or files from the clipboard.
          const raw = event.clipboardData?.getData("text/plain") ?? "";
          if (raw.length > 300_000 || !raw) return true;
          const lines = raw.replace(/\r\n?/g, "\n").replace(/[\t\x00-\x08\x0b\x0c\x0e-\x1f]/g, " ").split("\n");
          if (lines.length > 5_000) return true;
          const schema = view.state.schema;
          const fragment = Fragment.fromArray(lines.map((line) => schema.nodes.paragraph.create(
            null, line ? schema.text(line) : null,
          )));
          view.dispatch(view.state.tr.replaceSelection(new Slice(fragment, 1, 1)).scrollIntoView());
          return true;
        },
        handleDrop() { return true; },
      },
    })];
  },
});

export const webDocxExtensions = [
  StarterKit.configure({
    paragraph: false, heading: false, blockquote: false, code: false, codeBlock: false,
    bulletList: false, orderedList: false, listItem: false, listKeymap: false,
    hardBreak: false, horizontalRule: false, link: false, strike: false, trailingNode: false,
  }),
  Paragraph, SourceRun, LockedDocx, DocxTable, PreserveBlocks,
];
