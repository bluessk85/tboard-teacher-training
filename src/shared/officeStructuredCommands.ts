import { z } from "zod";

export const STRUCTURED_FORMATS = ["xlsx", "pptx", "markdown", "mindmap", "pdf", "whiteboard"] as const;
export type StructuredFormat = (typeof STRUCTURED_FORMATS)[number];
export const isStructuredFormat = (format: unknown): format is StructuredFormat =>
  STRUCTURED_FORMATS.some((value) => value === format);

export const STRUCTURED_TEXT_LIMIT = 4_000;
const xmlLine = (text: string) => !/[^\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text);
export const structuredText = z.string().max(STRUCTURED_TEXT_LIMIT).refine(xmlLine);

const boundedOrdinal = (max: number) => z.number().int().min(1).max(max);
export const sheetOrdinal = boundedOrdinal(24);
export const slideOrdinal = boundedOrdinal(120);
export const shapeOrdinal = boundedOrdinal(800);
export const paragraphOrdinal = boundedOrdinal(30);
export const runOrdinal = boundedOrdinal(100);
export const runOffset = z.number().int().min(0).max(100);
export const cellKind = z.enum(["text", "number"]);
export const cellAddress = z.string().max(10).refine((address) => {
  const match = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(address);
  if (!match || match[0] !== address || Number(match[2]) > 1_048_576) return false;
  let col = 0;
  for (const ch of match[1]) col = col * 26 + ch.charCodeAt(0) - 64;
  return col <= 16_384;
});

export const xlsxCommandSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("sheet.list") }),
  z.strictObject({ op: z.literal("cell.read"), sheet: sheetOrdinal, cell: cellAddress }),
  z.strictObject({ op: z.literal("cell.replace"), sheet: sheetOrdinal, cell: cellAddress, expected: structuredText, text: structuredText, kind: cellKind.optional() }),
]);
export const pptxCommandSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("slide.list") }),
  z.strictObject({ op: z.literal("slide.read"), slide: slideOrdinal, shape: shapeOrdinal, start: runOffset.default(0), limit: boundedOrdinal(8).default(6) }),
  z.strictObject({ op: z.literal("slide.replace"), slide: slideOrdinal, shape: shapeOrdinal, paragraph: paragraphOrdinal, run: runOrdinal, expected: structuredText, text: structuredText }),
]);
// Single logical line. Keep Hangul, tabs and astral Unicode, but reject lone
// surrogates and line separators so commands cannot split or inject a position.
const plainLine = (text: string) => !/[^\x09\x20-\x7E\xA0-\u2027\u202A-\uD7FF\uE000-\uFEFE\uFF00-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text);
export const markdownText = z.string().max(STRUCTURED_TEXT_LIMIT).refine(plainLine);
export const markdownLineOrdinal = boundedOrdinal(1_048_577);
const markdownEdit = { line: markdownLineOrdinal, expected: markdownText, text: markdownText };
export const markdownCommandSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("source.read"), start: markdownLineOrdinal.default(1), limit: boundedOrdinal(8).default(6) }),
  z.strictObject({ op: z.literal("source.replace"), ...markdownEdit }),
  z.strictObject({ op: z.literal("source.insert"), ...markdownEdit, text: markdownText.min(1) }),
]);

export const mindmapTitle = z.string().max(1_000).refine(plainLine);
export const mindmapNodeId = z.string().min(1).max(128).refine((id) => !/[^A-Za-z0-9_-]/.test(id));
export const MINDMAP_NODE_LIMIT = 1_200;
export const mindmapNodeOffset = z.number().int().min(0).max(MINDMAP_NODE_LIMIT);
const newMindmapTitle = mindmapTitle.refine((text) => text.trim().length > 0);
// One approval can create a complete bounded outline, without arbitrary operations.
export const MINDMAP_BATCH_LIMIT = 40;
const branchTitle = z.string().min(1).max(200).refine(plainLine).refine(t=>t.trim().length>0);
const mindmapBranch = z.strictObject({
  title: branchTitle,
  children: z.array(z.strictObject({title:branchTitle,children:z.array(branchTitle).max(8).optional()})).max(8).optional(),
});
export const mindmapTreeCommand = z.strictObject({
  op:z.literal("node.add_tree"),parent:mindmapNodeId.optional(),
  rootTitle:branchTitle.optional(),branches:z.array(mindmapBranch).min(1).max(12),
}).refine(c => (!c.rootTitle || !c.parent) && c.branches.reduce((n,b)=>n+1+(b.children??[]).reduce((m,k)=>m+1+(k.children?.length??0),0),0)<=MINDMAP_BATCH_LIMIT);
export const mindmapCommandSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("node.list"), start: mindmapNodeOffset.default(0), limit: boundedOrdinal(8).default(6) }),
  z.strictObject({ op: z.literal("node.rename"), id: mindmapNodeId, expected: mindmapTitle, text: newMindmapTitle }),
  z.strictObject({ op: z.literal("node.add"), parent: mindmapNodeId, text: newMindmapTitle }),
  mindmapTreeCommand,
]);

// Multi-line plain text (notes, PDF text boxes, whiteboard cards): allow tabs/LF, reject C0/C1/line-separators.
const plainMultiline = (text: string) => !/[^\x09\x0A\x20-\x7E\xA0-\u2027\u202A-\uD7FF\uE000-\uFEFE\uFF00-\uFFFD\u{10000}-\u{10FFFF}]/u.test(text);
export const PDF_PAGE_LIMIT = 300;
export const PDF_TEXT_OFFSET_LIMIT = 50_000;
export const PDF_TEXT_CHUNK_LIMIT = 1_500;
export const pdfPageOrdinal = boundedOrdinal(PDF_PAGE_LIMIT);
export const pdfTextOffset = z.number().int().min(0).max(PDF_TEXT_OFFSET_LIMIT);
export const pdfCoord = z.number().finite().min(0).max(14_400);
export const pdfDim = z.number().finite().min(1).max(14_400);
export const pdfReadText = z.string().max(PDF_TEXT_CHUNK_LIMIT).refine(plainMultiline);
export const pdfNoteText = z.string().max(1_000).refine(plainMultiline).refine((t) => t.trim().length > 0);
export const pdfBoxText = z.string().max(500).refine(plainMultiline).refine((t) => t.trim().length > 0);
export const pdfCommandSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("page.list") }),
  z.strictObject({ op: z.literal("page.read"), page: pdfPageOrdinal, start: pdfTextOffset.default(0), limit: boundedOrdinal(PDF_TEXT_CHUNK_LIMIT).default(800) }),
  z.strictObject({ op: z.literal("note.add"), page: pdfPageOrdinal, x: pdfCoord, y: pdfCoord, text: pdfNoteText }),
  z.strictObject({
    op: z.literal("text.add"),
    page: pdfPageOrdinal,
    x: pdfCoord,
    y: pdfCoord,
    width: z.number().finite().min(40).max(1_200).default(240),
    fontSize: z.number().finite().min(8).max(48).default(14),
    text: pdfBoxText,
  }),
]);

export const WHITEBOARD_ELEMENT_LIMIT = 1_200;
export const whiteboardId = z.string().min(1).max(128).refine((id) => !/[^A-Za-z0-9_:-]/.test(id));
export const whiteboardOffset = z.number().int().min(0).max(WHITEBOARD_ELEMENT_LIMIT);
export const whiteboardText = z.string().max(1_000).refine(plainMultiline);
export const whiteboardNonEmptyText = whiteboardText.refine((t) => t.trim().length > 0);
export const whiteboardTitle = z.string().max(200).refine(plainLine);
export const whiteboardAddKind = z.enum(["sticky", "text", "shape"]);
export const whiteboardElementKind = z.enum(["sticky", "text", "shape", "stroke", "connector", "image", "table", "sticker", "link", "frame", "other"]);
export const whiteboardShapeKind = z.enum(["rectangle", "rounded_rectangle", "ellipse", "diamond", "triangle"]);
export const whiteboardHexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
export const whiteboardCoord = z.number().finite().min(-10_000).max(10_000);
export const whiteboardSize = z.number().finite().min(40).max(1_200);
export const whiteboardCommandSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("element.list"), start: whiteboardOffset.default(0), limit: boundedOrdinal(8).default(6) }),
  z.strictObject({
    op: z.literal("element.add"),
    kind: whiteboardAddKind,
    text: whiteboardNonEmptyText,
    shape: whiteboardShapeKind.optional(),
    x: whiteboardCoord.optional(),
    y: whiteboardCoord.optional(),
    width: whiteboardSize.optional(),
    height: whiteboardSize.optional(),
    color: whiteboardHexColor.optional(),
  }),
  z.strictObject({ op: z.literal("element.update_text"), id: whiteboardId, expected: whiteboardText, text: whiteboardNonEmptyText }),
]);

export type XlsxCommand = z.output<typeof xlsxCommandSchema>;
export type PptxCommand = z.output<typeof pptxCommandSchema>;
export type MarkdownCommand = z.output<typeof markdownCommandSchema>;
export type MindmapCommand = z.output<typeof mindmapCommandSchema>;
export type PdfCommand = z.output<typeof pdfCommandSchema>;
export type WhiteboardCommand = z.output<typeof whiteboardCommandSchema>;
export type StructuredCommand = XlsxCommand | PptxCommand | MarkdownCommand | MindmapCommand | PdfCommand | WhiteboardCommand;

const commandSchemas = {
  xlsx: xlsxCommandSchema,
  pptx: pptxCommandSchema,
  markdown: markdownCommandSchema,
  mindmap: mindmapCommandSchema,
  pdf: pdfCommandSchema,
  whiteboard: whiteboardCommandSchema,
};

export function parseStructuredCommand(format: "xlsx", input: unknown): XlsxCommand;
export function parseStructuredCommand(format: "pptx", input: unknown): PptxCommand;
export function parseStructuredCommand(format: "markdown", input: unknown): MarkdownCommand;
export function parseStructuredCommand(format: "mindmap", input: unknown): MindmapCommand;
export function parseStructuredCommand(format: "pdf", input: unknown): PdfCommand;
export function parseStructuredCommand(format: "whiteboard", input: unknown): WhiteboardCommand;
export function parseStructuredCommand(format: StructuredFormat, input: unknown): StructuredCommand;
export function parseStructuredCommand(format: StructuredFormat, input: unknown): StructuredCommand {
  return commandSchemas[format].parse(input);
}

export const structuredFailureSchema = z.strictObject({
  ok: z.literal(false),
  code: z.enum(["unsupported", "stale", "expired", "invalid"]),
});
