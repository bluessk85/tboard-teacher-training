import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { docxCommandSchema } from "@shared/officeDocxCommands";
import { officeTarget, officeTargetCall } from "./officeTargets";

export function registerOfficeDocxTools(server: McpServer, env: Env) {
  server.registerTool("office_docx_request", {
    description: "Queue an operation in the owner's open DOCX editor using a handle from office_list_open_documents (optional with exactly one connected document) or its manual session_code. Every request needs browser approval. Use only organization-approved public or synthetic documents without personal information. Start with document.read; return the reported revision for edits. Block indices and UTF-16 offsets are zero-based. Export downloads a local copy in the browser and returns status only. Use office_docx_result with the returned document_handle (or legacy session_code) and id to retrieve the outcome.",
    inputSchema: { ...officeTarget, command: docxCommandSchema },
  }, async ({ command, ...target }) =>
    officeTargetCall(env, "docx", "submit", target, { operation: command }));

  server.registerTool("office_docx_result", {
    description: "Get the approved DOCX operation's status or bounded result. Results are temporary; never returns a DOCX file, binary content, or file paths.",
    inputSchema: { ...officeTarget, job_id: z.string().uuid() },
  }, async ({ job_id, ...target }) =>
    officeTargetCall(env, "docx", "result", target, { jobId: job_id }));
}
