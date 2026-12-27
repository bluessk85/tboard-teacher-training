import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OfficeFormat } from "@shared/officeBridge";
import { officeBridgeCall, officeDirectoryCall } from "../lib/officeBridge";

export const officeTarget = {
  document_handle: z.string().uuid().optional().describe("Handle from office_list_open_documents. Specify when multiple documents are connected."),
  session_code: z.string().uuid().optional().describe("Legacy manual code. Do not combine with document_handle."),
};
type Target = { document_handle?: string; session_code?: string };

export async function officeToolReply(response: Response) {
  const data = await response.json<Record<string, unknown>>();
  const selected = response.headers.get("X-Office-Document-Handle");
  // Capture the exact target at submit. Never re-select a document when polling a result.
  if (selected) data.document_handle = selected;
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], isError: !response.ok };
}

export async function officeTargetCall(env: Env, format: OfficeFormat, action: "submit" | "result", target: Target, body: object) {
  const { document_handle, session_code } = target;
  if ((document_handle && session_code) || (action === "result" && !document_handle && !session_code)) {
    return officeToolReply(Response.json({ error: "Specify exactly one document_handle or session_code for a result; do not combine them." }, { status: 400 }));
  }

  const response = await officeDirectoryCall(env, action, { ...body, format, handle: document_handle ?? session_code });
  if (session_code && response.status === 404 && (await response.clone().json<{ code?: string }>()).code === "office_document_not_open") {
    // A manually supplied legacy code can address an unlisted legacy session.
    return officeToolReply(await officeBridgeCall(env, session_code, action, { ...body, format }));
  }
  return officeToolReply(response);
}

export function registerOfficeDiscoveryTools(server: McpServer, env: Env) {
  server.registerTool("office_list_open_documents", {
    description: "List open TBoard Office documents explicitly connected by the owner. Returns temporary handles, formats, matching editor labels, and expiry only; never names, paths or content. When one document is listed use its format tool (or omit the request target). For multiple documents ask which label the user wants, then pass its document_handle. Browser approval still applies.",
    inputSchema: {},
  }, async () => officeToolReply(await officeDirectoryCall(env, "list")));
}
