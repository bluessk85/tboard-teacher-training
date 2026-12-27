import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import {
  docxCommandSchema, DOCX_COMMAND_MAX_TEXT, DOCX_COMMAND_MAX_BLOCKS, type DocxCommand,
} from "@shared/officeDocxCommands";
import { parseDocxTableRows } from "@shared/officeDocxTable";

const MAX_READ = 4_000;
const SESSION_MS = 5 * 60_000;
const APPROVAL_MS = 45_000;
export type DocxApprovalPreview = {
  op: DocxCommand["op"];
  revision: number;
  textToShare?: unknown;
  change?: unknown;
};
export type DocxCommandResult =
  | { ok: true; revision: number; data: unknown }
  | { ok: false; code: "bad_request" | "unsupported_target" | "revision_changed" | "too_large" | "unavailable" | "busy" | "denied" | "expired" | "failed" };
type ErrorCode = Extract<DocxCommandResult, { ok: false }>["code"];
export type DocxMcpGate = {
  // Called by the local browser only; render preview as text, then approve the exact request.
  approve(preview: DocxApprovalPreview, signal: AbortSignal): Promise<boolean>;
  // A private, user-enabled session bound to the authenticated owner and this current open document.
  isCurrent(): boolean;
  // False unless the owner has explicitly limited this connection to public/synthetic material.
  isShareableDocument(): boolean;
  claim?(signal: AbortSignal): Promise<boolean>;
};
export type DocxMcpAdapter = {
  run(command: unknown): Promise<DocxCommandResult>;
  dispose(): void;
};
type AdapterOptions = DocxMcpGate & {
  nativeWord?: boolean;
  prepareExport(content: JSONContent): Promise<Uint8Array>;
  downloadExport(bytes: Uint8Array): void;
};
class CommandError extends Error {
  constructor(readonly code: ErrorCode) { super(code); }
}
const fail = (code: ErrorCode): never => { throw new CommandError(code); };

function splitsPair(text: string, at: number) {
  return at > 0 && at < text.length && /[\uD800-\uDBFF]/.test(text[at - 1]) && /[\uDC00-\uDFFF]/.test(text[at]);
}

function take(text: string, max: number) {
  if (splitsPair(text, max)) return text.slice(0, max - 1);
  return text.slice(0, max);
}

function prepare(editor: Editor, command: DocxCommand, currentRevision: number, nativeWord = false) {
  const { doc } = editor.state;
  if (doc.childCount > DOCX_COMMAND_MAX_BLOCKS) fail("too_large");
  const blocks: { node: ProseMirrorNode; pos: number }[] = [];
  doc.forEach((node, pos) => { blocks.push({ node, pos }); });
  const get = (index: number) => blocks[index] ?? fail("unsupported_target");
  const isParagraph = (node: ProseMirrorNode) => nativeWord
    ? ["docParagraph", "docHeading", "docListItem"].includes(node.type.name) : node.type.name === "paragraph";
  const paragraph = (index: number) => {
    const item = get(index);
    if (!isParagraph(item.node)) fail("unsupported_target");
    if (nativeWord) {
      // Do not offset-map through fields, pictures, notes, protected/revision blocks, or other atom nodes.
      let plain = true;
      item.node.forEach((child) => { if (!child.isText || child.marks.some(m=>["link","refField","instrField","ctrlCheckbox","rprChange","redaction","comment","ins","del","docSym"].includes(m.type.name))) plain=false; });
      if (!plain || item.node.attrs.sdtShell || item.node.attrs.blockRevision || item.node.attrs.moveRevision || item.node.attrs.paraMarkDel || item.node.attrs.bookmarks || item.node.attrs.commentStarts) fail("unsupported_target");
    }
    return item;
  };
  const range = (index: number, from: number, to: number) => {
    const item = paragraph(index);
    const text = item.node.textContent;
    if (from > to || to > text.length || splitsPair(text, from) || splitsPair(text, to)) fail("bad_request");
    return { start: item.pos + 1 + from, end: item.pos + 1 + to, text: text.slice(from, to) };
  };
  function edits(change: unknown, data: unknown, transact: (tr: Transaction) => Transaction) {
    return { preview: { op: command.op, revision: currentRevision, change }, data, transact };
  }
  function reads(data: unknown) {
    return { preview: { op: command.op, revision: currentRevision, textToShare: data }, data };
  }
  function boundedGrowth(addedText: number, addedBlocks = 0) {
    if (blocks.length + addedBlocks > DOCX_COMMAND_MAX_BLOCKS) fail("too_large");
    const tableText = blocks.reduce((sum, { node }) => sum + (node.type.name === "docxTable"
      ? parseDocxTableRows(node.attrs.rows).flat().reduce((total, cell) => total + cell.length, 0)
      : 0), 0);
    if (doc.textContent.length + tableText + addedText > DOCX_COMMAND_MAX_TEXT) fail("too_large");
  }
  switch (command.op) {
    case "document.read": {
      let remaining = MAX_READ, at = command.firstBlock;
      let nextOffset = 0;
      if (command.firstOffset) range(at, command.firstOffset, command.firstOffset);
      const results = [];
      for (; at < blocks.length && at < command.firstBlock + command.limit; at++) {
        const node = blocks[at].node;
        if (isParagraph(node)) {
          if (remaining <= 0) break;
          const from = at === command.firstBlock ? command.firstOffset : 0;
          const text = take(node.textContent.slice(from), Math.min(2_000, remaining));
          const to = from + text.length;
          remaining -= text.length;
          results.push({ block: at, kind: "paragraph", from, to, text, truncated: to < node.textContent.length });
          if (to < node.textContent.length) {
            nextOffset = to;
            break;
          }
        } else if (node.type.name === "docxTable" || (nativeWord && node.type.name === "docTable")) {
          const rows = nativeWord ? Array.from({length:node.childCount},(_,r)=>Array.from({length:node.child(r).childCount},()=> "")) : parseDocxTableRows(node.attrs.rows);
          results.push({ block: at, kind: "table", rows: rows.length, columns: rows[0]?.length || 1, editable: false });
        } else {
          results.push({ block: at, kind: node.attrs.label === "표" ? "table" : "preserved", editable: false });
        }
      }
      return reads({ firstBlock: command.firstBlock, nextBlock: at < blocks.length ? at : null, nextOffset, blocks: results });
    }
    case "document.find": {
      const matches: { block: number; from: number; to: number }[] = [];
      for (const [i, item] of blocks.entries()) {
        if (!isParagraph(item.node)) continue;
        const text = item.node.textContent;
        for (let from = text.indexOf(command.query); from !== -1; from = text.indexOf(command.query, from + command.query.length)) {
          if (matches.length === 50) return reads({ matches, truncated: true });
          matches.push({ block: i, from, to: from + command.query.length });
        }
      }
      return reads({ matches, truncated: false });
    }
    case "document.replace": {
      const hit = range(command.block, command.from, command.to);
      if (hit.text !== command.expected) fail("revision_changed");
      boundedGrowth(command.text.length - hit.text.length);
      return edits({ block: command.block, before: hit.text, after: command.text }, { replaced: hit.text !== command.text },
        (tr) => hit.text === command.text ? tr : tr.insertText(command.text, hit.start, hit.end));
    }
    case "document.insert": {
      const hit = range(command.block, command.offset, command.offset);
      boundedGrowth(command.text.length);
      return edits({ block: command.block, offset: command.offset, text: command.text }, { inserted: true },
        (tr) => tr.insertText(command.text, hit.start));
    }
    case "document.insertParagraphs": {
      const ref = get(command.afterBlock);
      boundedGrowth(command.paragraphs.reduce((sum, s) => sum + s.length, 0), command.paragraphs.length);
      const schema = editor.state.schema;
      return edits({ afterBlock: command.afterBlock, paragraphs: command.paragraphs }, { inserted: true },
        (tr) => tr.insert(ref.pos + ref.node.nodeSize, command.paragraphs.map((p) => schema.nodes[nativeWord ? "docParagraph" : "paragraph"].create(null, p ? schema.text(p) : null))));
    }
    case "document.format": {
      if ("align" in command) {
        const item = paragraph(command.block);
        return edits({ block: command.block, align: command.align }, { formatted: true },
          (tr) => tr.setNodeMarkup(item.pos, undefined, { ...item.node.attrs, align: command.align }));
      }
      const item = range(command.block, command.from, command.to);
      if (item.start === item.end) fail("bad_request");
      const mark = editor.state.schema.marks[command.mark];
      return edits({ block: command.block, text: item.text, mark: command.mark, enabled: command.enabled }, { formatted: true },
        (tr) => command.enabled ? tr.addMark(item.start, item.end, mark.create()) : tr.removeMark(item.start, item.end, mark));
    }
    case "table.insert": {
      const ref = get(command.afterBlock);
      boundedGrowth(command.rows.flat().reduce((sum, s) => sum + s.length, 0), 1);
      if (nativeWord) {
        const schema=editor.state.schema;
        const table=schema.nodes.docTable.create(null,command.rows.map(row=>schema.nodes.docTableRow.create(null,row.map(value=>
          schema.nodes.docTableCell.create(null,schema.nodes.docParagraph.create(null,value?schema.text(value):null))))));
        return edits({afterBlock:command.afterBlock,rows:command.rows},{inserted:true},tr=>tr.insert(ref.pos+ref.node.nodeSize,table));
      }
      return edits({ afterBlock: command.afterBlock, rows: command.rows }, { inserted: true },
        (tr) => tr.insert(ref.pos + ref.node.nodeSize, editor.state.schema.nodes.docxTable.create({ rows: command.rows })));
    }
    case "document.export":
      if (nativeWord) fail("unsupported_target");
      return { preview: { op: command.op, revision: currentRevision, change: { localDocxCopy: true } }, data: { downloaded: true } };
  }
}

/**
 * Create only after the owner explicitly opens an approved bridge session.
 * No transport, credentials, globals, storage or direct file exposure.
 */
export function createDocxMcpAdapter(editor: Editor, options: AdapterOptions): DocxMcpAdapter {
  const deadline = Date.now() + SESSION_MS;
  let currentRevision = 0;
  let disposed = false;
  let pending: AbortController | null = null;
  const observe = ({ transaction }: { transaction: Transaction }) => {
    if (transaction.docChanged) {
      currentRevision++;
      pending?.abort();
    }
  };
  editor.on("transaction", observe);
  function dispose() {
    if (disposed) return;
    disposed = true;
    pending?.abort();
    editor.off("transaction", observe);
    editor.off("destroy", dispose);
    clearTimeout(expiry);
  }
  editor.on("destroy", dispose);
  const expiry = setTimeout(dispose, SESSION_MS);

  async function run(raw: unknown): Promise<DocxCommandResult> {
    let token: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unavailable = () => disposed || editor.isDestroyed || !editor.isEditable || !options.isCurrent() || !options.isShareableDocument();
    try {
      if (Date.now() >= deadline) fail("expired");
      if (unavailable()) fail("unavailable");
      if (pending) fail("busy");
      let command: DocxCommand;
      try { command = docxCommandSchema.parse(raw); }
      catch { return { ok: false, code: "bad_request" }; }
      if ("revision" in command && command.revision !== undefined && command.revision !== currentRevision) fail("revision_changed");
      const seen = currentRevision;
      const original = editor.state.doc;
      const plan = prepare(editor, command, seen, options.nativeWord === true);
      token = new AbortController();
      pending = token;
      const approved = new Promise<boolean>((resolve, reject) => {
        token!.signal.addEventListener("abort", () => resolve(false), { once: true });
        // Approval UI must not be able to change the planned command or result.
        void Promise.resolve().then(() => options.approve(structuredClone(plan.preview), token!.signal)).then(resolve, reject);
      });
      let timedOut = false;
      timer = setTimeout(() => { timedOut = true; token?.abort(); }, APPROVAL_MS);
      const agreed = await approved;
      const check = () => {
        if (Date.now() >= deadline || timedOut) fail("expired");
        if (unavailable()) fail("unavailable");
        if (seen !== currentRevision || editor.state.doc !== original) fail("revision_changed");
      };
      check();
      if (!agreed || token.signal.aborted) fail("denied");
      if (options.claim) {
        const claimed = await options.claim(token.signal);
        check();
        if (!claimed || token.signal.aborted) fail("unavailable");
      }
      if (command.op === "document.export") {
        const bytes = await options.prepareExport(original.toJSON());
        check();
        if (token.signal.aborted) fail("denied");
        options.downloadExport(bytes);
      } else if ("transact" in plan && plan.transact) {
        const tr = plan.transact(editor.state.tr);
        if (tr.docChanged) {
          editor.view.dispatch(tr);
          if (seen === currentRevision) fail("failed");
        }
      }
      return { ok: true, revision: currentRevision, data: plan.data };
    } catch (error) {
      return { ok: false, code: error instanceof CommandError ? error.code : "failed" };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      token?.abort();
      if (token && pending === token) pending = null;
    }
  }
  return { run, dispose };
}
