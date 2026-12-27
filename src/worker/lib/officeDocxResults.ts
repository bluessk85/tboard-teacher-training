import { z } from "zod";
import { DOCX_COMMAND_MAX_BLOCKS, DOCX_COMMAND_MAX_TEXT, type DocxCommand } from "@shared/officeDocxCommands";

const block = z.number().int().min(0).max(DOCX_COMMAND_MAX_BLOCKS - 1);
const offset = z.number().int().min(0).max(DOCX_COMMAND_MAX_TEXT);
const range = { block, from: offset, to: offset };
const readBlock = z.union([
  z.strictObject({ ...range, kind: z.literal("paragraph"), text: z.string().max(2_000), truncated: z.boolean() }),
  z.strictObject({
    block, kind: z.literal("table"), editable: z.literal(false),
    rows: z.number().int().min(1).max(8), columns: z.number().int().min(1).max(6),
  }),
  z.strictObject({ block, kind: z.enum(["table", "preserved"]), editable: z.literal(false) }),
]);
const readPage = z.strictObject({
  firstBlock: block,
  nextBlock: block.nullable(),
  nextOffset: offset,
  blocks: z.array(readBlock).max(10),
}).refine(({ blocks }) =>
  blocks.reduce((sum, row) => sum + (row.kind === "paragraph" ? row.text.length : 0), 0) <= 4_000 &&
  blocks.every((row) => row.kind !== "paragraph" || row.to - row.from === row.text.length));
const results = {
  "document.read": readPage,
  "document.find": z.strictObject({ matches: z.array(z.strictObject(range)).max(50), truncated: z.boolean() }),
  "document.replace": z.strictObject({ replaced: z.boolean() }),
  "document.insert": z.strictObject({ inserted: z.literal(true) }),
  "document.insertParagraphs": z.strictObject({ inserted: z.literal(true) }),
  "document.format": z.strictObject({ formatted: z.literal(true) }),
  "table.insert": z.strictObject({ inserted: z.literal(true) }),
  // The editor starts a local download; never send bytes, filenames or paths through MCP.
  "document.export": z.strictObject({ downloaded: z.literal(true) }),
} satisfies Record<DocxCommand["op"], z.ZodType>;
const failure = z.strictObject({
  ok: z.literal(false),
  code: z.enum(["bad_request", "unsupported_target", "revision_changed", "too_large", "unavailable", "busy", "denied", "expired", "failed"]),
});

export function parseDocxOfficeResult(op: DocxCommand["op"], ok: unknown, value: unknown) {
  if (ok === false) return failure.parse(value);
  if (ok !== true) throw Error("Invalid DOCX result status");
  return z.strictObject({
    ok: z.literal(true),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    data: results[op],
  }).parse(value);
}
