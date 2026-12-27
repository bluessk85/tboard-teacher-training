import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { officeActionNames,parseOfficeOperation } from '@shared/officeBridge';
import { officeTarget, officeTargetCall } from './officeTargets';
export function registerOfficeTools(server:McpServer,env:Env){
 server.registerTool('office_hwp_request',{
  description:'Request a real edit/read in an open TBoard HWP/HWPX web editor. The owner must enable MCP in the editor. Use office_list_open_documents and pass its document_handle, omit the target only for a single connected document, or pass a manual session_code. Requests require browser approval unless the owner enabled automatic execution for this document. Actions and arguments: read_text {}, find_text {find}, list_tables {}, read_table {table,fromRow?}, list_fields {}, check_layout {}, replace_text {find,replacement,occurrence?}, replace_all {find,replacement}, insert_paragraphs {where:"end"|"before"|"after",anchor?,occurrence?,paragraphs:[...]}, insert_table {where,anchor?,rows:[[...]],header?}, fill_field {field,value}, fill_cells {table,cells:[{row,col,text}],overwrite?}. Indices 1-based. Use office_hwp_result with the returned document_handle (or legacy session_code) and id. No arbitrary script execution, no unattended saving, no file is overwritten.',
  inputSchema:{...officeTarget,action:z.enum(officeActionNames),args:z.record(z.string(),z.unknown())}
 },async({action,args,...target})=>{try{const operation=parseOfficeOperation({action,args});return await officeTargetCall(env,'hwp','submit',target,{operation});}catch(e){return {content:[{type:'text',text:String(e)}],isError:true};}});
 server.registerTool('office_hwp_result',{
  description:'Get pending/running/rejected/completed/failed status and result for a previously submitted browser office_hwp_request. Use the exact document_handle or session_code for that job. Wait for owner approval. Results are temporary.',
  inputSchema:{...officeTarget,job_id:z.string().uuid()}
 },async({job_id,...target})=>officeTargetCall(env,'hwp','result',target,{jobId:job_id}));
}
