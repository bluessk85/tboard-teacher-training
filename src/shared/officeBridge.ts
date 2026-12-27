import { z } from 'zod';
import type { DocxCommand } from './officeDocxCommands';
import type { StructuredCommand } from './officeStructuredCommands';
export const officeActionNames=['read_text','find_text','list_tables','read_table','list_fields','check_layout','replace_text','replace_all','insert_paragraphs','insert_table','fill_field','fill_cells'] as const;
const short=z.string().min(1).max(2000), content=z.string().max(8000), ordinal=z.number().int().min(1).max(10000);
const schemas={
 read_text:z.object({}).strict(), find_text:z.object({find:short}).strict(), list_tables:z.object({}).strict(), read_table:z.object({table:ordinal,fromRow:ordinal.optional()}).strict(),list_fields:z.object({}).strict(),check_layout:z.object({}).strict(),
 replace_text:z.object({find:short,replacement:content,occurrence:ordinal.optional()}).strict(),replace_all:z.object({find:short,replacement:content}).strict(),
 insert_paragraphs:z.object({where:z.enum(['end','before','after']),anchor:short.optional(),occurrence:ordinal.optional(),paragraphs:z.array(z.string().max(1500)).min(1).max(50)}).strict(),
 insert_table:z.object({where:z.enum(['end','before','after']),anchor:short.optional(),occurrence:ordinal.optional(),rows:z.array(z.array(z.string().max(500)).min(1).max(12)).min(1).max(30),header:z.boolean().optional()}).strict(),
 fill_field:z.object({field:ordinal,value:content}).strict(),fill_cells:z.object({table:ordinal,cells:z.array(z.object({row:ordinal,col:ordinal,text:z.string().max(1000)}).strict()).min(1).max(50),overwrite:z.boolean().default(false)}).strict()
} satisfies Record<(typeof officeActionNames)[number],z.ZodType>;
export type OfficeActionName=(typeof officeActionNames)[number];
export type OfficeOperation={action:OfficeActionName;args:Record<string,unknown>};
export function parseOfficeOperation(value:unknown):OfficeOperation {
 const root=z.object({action:z.enum(officeActionNames),args:z.record(z.string(),z.unknown())}).strict().parse(value);
 if(JSON.stringify(root).length>24000)throw Error('Command too large');
 const args=schemas[root.action].parse(root.args) as Record<string,unknown>;
 if(['insert_paragraphs','insert_table'].includes(root.action)&&args.where!=='end'&&!args.anchor)throw Error('anchor required');
 if(root.action==='insert_table'){const rows=args.rows as string[][];if(rows.some(r=>r.length!==rows[0].length))throw Error('Rows must have equal column counts');}
 return {action:root.action,args};
}
export type OfficeFormat = (typeof OFFICE_FORMATS)[number];
export const OFFICE_REJECTION_REASONS=["declined","approval_timeout","document_changed","cannot_prepare","unavailable"] as const;
export type OfficeRejectionReason=typeof OFFICE_REJECTION_REASONS[number];
type OfficeJobState = {
 id: string;
 state: 'pending' | 'running' | 'complete' | 'rejected' | 'failed';
 createdAt: number;
 rejectionReason?: OfficeRejectionReason;
 result?: unknown;
};
export type OfficeJob = OfficeJobState & {operation: OfficeOperation};
export type DocxOfficeJob = OfficeJobState & {operation: DocxCommand};
export type StructuredOfficeJob = OfficeJobState & {operation: StructuredCommand};
export const ID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const OFFICE_FORMATS = ["hwp", "docx", "xlsx", "pptx", "markdown", "mindmap", "pdf", "whiteboard"] as const;
export const isOfficeFormat = (format: unknown): format is OfficeFormat => OFFICE_FORMATS.some((candidate) => candidate === format);
export type OpenOfficeDocument = {
 document_handle: string;
 format: OfficeFormat;
 label: string;
 expires_at: number;
};
export const OFFICE_DISCOVERY_TTL = 5 * 60_000;
export const OFFICE_DISCOVERY_LEASE = 20_000;
