/** Client install snippets for TBoard remote MCP. Token is optional (OAuth uses URL only). */

export const MCP_SERVER_NAME = "tboard";
export const MCP_TOKEN_PREFIX = "tbmcp_";

export type McpClientSnippets = {
  url: string;
  cursorJson: string;
  cursorInstallUrl: string;
  cursorDeeplink: string;
  vscodeJson: string;
  vscodeDeeplink: string;
  claudeConnectorUrl: string;
  claudeCode: string;
  geminiAppsUrl: string;
  geminiCli: string;
  geminiJson: string;
  antigravityCli: string;
  antigravityJson: string;
  grok: string;
  codex: string;
};

/** A login grant or API token that has actually been used by an MCP client. */
export type McpConnection = {
  id: string;
  kind: "oauth" | "token";
  name: string;
  connectedAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
};

function utf8ToBase64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin);
}

export function encodeMcpInstallConfig(config: Record<string, unknown>): string {
  return utf8ToBase64(JSON.stringify(config));
}

export function cursorMcpInstallUrl(name: string, config: Record<string, unknown>): string {
  const encoded = encodeURIComponent(encodeMcpInstallConfig(config));
  return `https://cursor.com/en/install-mcp?name=${encodeURIComponent(name)}&config=${encoded}`;
}

export function cursorMcpDeeplink(name: string, config: Record<string, unknown>): string {
  const encoded = encodeURIComponent(encodeMcpInstallConfig(config));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encoded}`;
}

/** VS Code `vscode:mcp/install?{json}` — name lives inside the JSON payload. */
export function vscodeMcpDeeplink(name: string, url: string, token?: string): string {
  const obj: Record<string, unknown> = { name, type: "http", url };
  if (token) obj.headers = { Authorization: `Bearer ${token}` };
  return `vscode:mcp/install?${encodeURIComponent(JSON.stringify(obj))}`;
}

/** Claude.ai add-custom-connector dialog with name and URL prefilled. */
export function claudeConnectorInstallUrl(name: string, url: string): string {
  return `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(url)}`;
}

function cursorConfig(url: string, token?: string): Record<string, unknown> {
  if (!token) return { url };
  return { url, headers: { Authorization: `Bearer ${token}` } };
}

function vscodeConfig(url: string, token?: string): Record<string, unknown> {
  if (!token) return { type: "http", url };
  return { type: "http", url, headers: { Authorization: `Bearer ${token}` } };
}

function geminiConfig(url: string, token?: string): Record<string, unknown> {
  if (!token) return { httpUrl: url };
  return { httpUrl: url, headers: { Authorization: `Bearer ${token}` } };
}

function antigravityConfig(url: string, token?: string): Record<string, unknown> {
  if (!token) return { serverUrl: url };
  return { serverUrl: url, headers: { Authorization: `Bearer ${token}` } };
}

export function mcpClientSnippets(url: string, token?: string): McpClientSnippets {
  const config = cursorConfig(url, token);
  const cursorJson = JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: config } }, null, 2);
  const vscodeJson = JSON.stringify(
    { servers: { [MCP_SERVER_NAME]: vscodeConfig(url, token) } },
    null,
    2,
  );
  const headerFlag = token ? ` --header "Authorization: Bearer ${token}"` : "";
  const claudeCode = token
    ? `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${url}${headerFlag}`
    : `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${url} && claude mcp login ${MCP_SERVER_NAME}`;
  const grok = `grok mcp add --transport http ${MCP_SERVER_NAME} ${url}${headerFlag}`;
  const geminiCli = `gemini mcp add --transport http --scope user ${MCP_SERVER_NAME} ${url}${headerFlag}`;
  const antigravityCli = `agy mcp add --type http${headerFlag} ${MCP_SERVER_NAME} ${url}`;
  const geminiJson = JSON.stringify(
    { mcpServers: { [MCP_SERVER_NAME]: geminiConfig(url, token) } },
    null,
    2,
  );
  const antigravityJson = JSON.stringify(
    { mcpServers: { [MCP_SERVER_NAME]: antigravityConfig(url, token) } },
    null,
    2,
  );
  const codex = token
    ? `export TBOARD_MCP_TOKEN='${token}'\ncodex mcp add ${MCP_SERVER_NAME} --url ${url} --bearer-token-env-var TBOARD_MCP_TOKEN`
    : `codex mcp add ${MCP_SERVER_NAME} --url ${url}`;
  return {
    url,
    cursorJson,
    cursorInstallUrl: cursorMcpInstallUrl(MCP_SERVER_NAME, config),
    cursorDeeplink: cursorMcpDeeplink(MCP_SERVER_NAME, config),
    vscodeJson,
    vscodeDeeplink: vscodeMcpDeeplink(MCP_SERVER_NAME, url, token),
    claudeConnectorUrl: claudeConnectorInstallUrl("TBoard", url),
    claudeCode,
    geminiAppsUrl: "https://gemini.google.com/apps",
    geminiCli,
    geminiJson,
    antigravityCli,
    antigravityJson,
    grok,
    codex,
  };
}
