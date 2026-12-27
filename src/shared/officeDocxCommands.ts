import { z } from "zod";
import { parseDocxTableRows } from "./officeDocxTable";

export const DOCX_COMMAND_MAX_TEXT = 300_000;
export const DOCX_COMMAND_MAX_BLOCKS = 5_000;
const xmlLine = (s: string) => !/[^\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(s);
const line = z.string().max(2_000).refine(xmlLine);
const query = z.string().min(1).max(200).refine(xmlLine);
const block = z.number().int().min(0).max(DOCX_COMMAND_MAX_BLOCKS - 1);
const offset = z.number().int().min(0).max(DOCX_COMMAND_MAX_TEXT);
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const docxCommandSchema = z.union([
  z.strictObject({ op: z.literal("document.read"), firstBlock: block.default(0), firstOffset: offset.default(0), limit: z.number().int().min(1).max(10).default(5) }),
  z.strictObject({ op: z.literal("document.find"), query, revision: revision.optional() }),
  z.strictObject({ op: z.literal("document.replace"), revision, block, from: offset, to: offset, expected: query, text: line }),
  z.strictObject({ op: z.literal("document.insert"), revision, block, offset, text: line.refine((s) => s.length > 0) }),
  z.strictObject({ op: z.literal("document.insertParagraphs"), revision, afterBlock: block, paragraphs: z.array(line).min(1).max(8) }),
  z.strictObject({ op: z.literal("document.format"), revision, block, from: offset, to: offset, mark: z.enum(["bold", "italic", "underline"]), enabled: z.boolean() }),
  z.strictObject({ op: z.literal("document.format"), revision, block, align: z.enum(["left", "center", "right"]) }),
  z.strictObject({ op: z.literal("table.insert"), revision, afterBlock: block, rows: z.array(z.array(line).min(1).max(6)).min(1).max(8).transform(parseDocxTableRows) }),
  z.strictObject({ op: z.literal("document.export"), revision }),
]);
export type DocxCommand = z.output<typeof docxCommandSchema>;
