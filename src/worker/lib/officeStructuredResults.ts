import { z } from "zod";
import {
  cellAddress, cellKind, markdownLineOrdinal, markdownText, MINDMAP_NODE_LIMIT, mindmapNodeId, mindmapNodeOffset, mindmapTitle,
  paragraphOrdinal, PDF_TEXT_OFFSET_LIMIT, pdfDim, pdfPageOrdinal, pdfReadText, pdfTextOffset,
  runOffset, runOrdinal, shapeOrdinal, sheetOrdinal,
  slideOrdinal, structuredFailureSchema, structuredText, WHITEBOARD_ELEMENT_LIMIT,
  whiteboardElementKind, whiteboardId, whiteboardOffset, whiteboardText, whiteboardTitle, type StructuredCommand,
} from "@shared/officeStructuredCommands";

const changed = z.strictObject({ changed: z.boolean() });
const schemas = {
  "sheet.list": z.strictObject({ sheets: z.array(z.strictObject({
    sheet: sheetOrdinal, name: structuredText.refine((name) => name.length > 0 && name.length <= 128),
  })).min(1).max(24).refine((sheets) => sheets.every((item, index) => item.sheet === index + 1)) }),
  "cell.read": z.strictObject({ sheet: sheetOrdinal, cell: cellAddress, text: structuredText, editable: z.boolean(), kind: cellKind.optional() }),
  "cell.replace": changed,
  "slide.list": z.strictObject({ count: slideOrdinal }),
  "slide.read": z.strictObject({
    slide: slideOrdinal, shape: shapeOrdinal, shapeCount: shapeOrdinal,
    runs: z.array(z.strictObject({ paragraph: paragraphOrdinal, run: runOrdinal, text: structuredText })).max(8),
    nextOffset: runOffset.nullable(),
  }).refine(({ shape, shapeCount, runs }) =>
    shape <= shapeCount && runs.every((entry, index) => {
      if (index === 0) return true;
      const prev = runs[index - 1];
      return entry.paragraph > prev.paragraph || (entry.paragraph === prev.paragraph && entry.run > prev.run);
    })),
  "slide.replace": changed,
  "source.read": z.strictObject({
    lines: z.array(z.strictObject({ line: markdownLineOrdinal, text: markdownText.nullable() })).max(8),
    next: markdownLineOrdinal.nullable(),
  }),
  "source.replace": changed,
  "source.insert": changed,
  "node.list": z.strictObject({
    nodes: z.array(z.strictObject({ id: mindmapNodeId, parent: mindmapNodeId.nullable(), title: mindmapTitle.nullable() })).max(8),
    next: mindmapNodeOffset.nullable(),
  }).refine(({ nodes }) => new Set(nodes.map(({ id }) => id)).size === nodes.length && nodes.every(({ id, parent }) => id !== parent)),
  "node.rename": changed,
  "node.add": changed,
  "node.add_tree": z.strictObject({ changed: z.boolean(), added: z.number().int().min(1).max(40) }),
  "page.list": z.strictObject({ count: pdfPageOrdinal }),
  "page.read": z.strictObject({
    page: pdfPageOrdinal,
    width: pdfDim,
    height: pdfDim,
    text: pdfReadText,
    nextOffset: pdfTextOffset.nullable(),
  }),
  "note.add": changed,
  "text.add": changed,
  "element.list": z.strictObject({
    pageId: whiteboardId,
    pageTitle: whiteboardTitle,
    total: whiteboardOffset,
    elements: z.array(z.strictObject({
      id: whiteboardId,
      kind: whiteboardElementKind,
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().finite().min(0),
      height: z.number().finite().min(0),
      text: whiteboardText.nullable().optional(),
      shape: z.string().max(40).optional(),
    })).max(8),
    next: whiteboardOffset.nullable(),
  }).refine(({ elements }) => new Set(elements.map(({ id }) => id)).size === elements.length),
  "element.add": z.strictObject({ changed: z.boolean(), id: whiteboardId.optional() }),
  "element.update_text": changed,
} satisfies Record<StructuredCommand["op"], z.ZodType>;

export function parseStructuredOfficeResult(command: StructuredCommand, ok: unknown, value: unknown) {
  if (ok === false) return structuredFailureSchema.parse(value);
  if (ok !== true) throw Error("Invalid structured Office result status");
  const schema = <T extends z.ZodType>(data: T) => z.strictObject({ ok: z.literal(true), data });
  switch (command.op) {
    case "cell.read":
      return schema(schemas["cell.read"].refine((data) => data.cell === command.cell && data.sheet === command.sheet)).parse(value);
    case "slide.read":
      return schema(schemas["slide.read"].refine((data) =>
        data.slide === command.slide && data.shape === command.shape &&
        data.runs.length <= command.limit && command.start + data.runs.length <= 100 &&
        (data.nextOffset === null || (data.runs.length > 0 && data.nextOffset === command.start + data.runs.length && data.nextOffset < 100)),
      )).parse(value);
    case "source.read":
      return schema(schemas["source.read"].refine(({ lines, next }) =>
        lines.length <= command.limit &&
        lines.every(({ line }, index) => line === command.start + index) &&
        (next === null || (lines.length > 0 && next === command.start + lines.length)),
      )).parse(value);
    case "node.list":
      return schema(schemas["node.list"].refine(({ nodes, next }) =>
        nodes.length <= command.limit && command.start + nodes.length <= MINDMAP_NODE_LIMIT &&
        (next === null || (nodes.length > 0 && next === command.start + nodes.length && next < MINDMAP_NODE_LIMIT)),
      )).parse(value);
    case "node.add_tree":
      return schema(schemas["node.add_tree"].refine(data => data.changed && data.added === command.branches.reduce((n,b)=>n+1+(b.children??[]).reduce((m,k)=>m+1+(k.children?.length??0),0),0))).parse(value);
    case "page.read":
      return schema(schemas["page.read"].refine((data) =>
        data.page === command.page && data.text.length <= command.limit &&
        (data.nextOffset === null || (data.nextOffset === command.start + data.text.length && data.nextOffset <= PDF_TEXT_OFFSET_LIMIT)),
      )).parse(value);
    case "element.list":
      return schema(schemas["element.list"].refine(({ elements, next, total }) =>
        elements.length <= command.limit && command.start + elements.length <= Math.min(total, WHITEBOARD_ELEMENT_LIMIT) &&
        (next === null || (elements.length > 0 && next === command.start + elements.length && next < Math.min(total, WHITEBOARD_ELEMENT_LIMIT))),
      )).parse(value);
    default:
      return schema(schemas[command.op]).parse(value);
  }
}
