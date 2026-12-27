import { useEffect, useState, type RefObject } from "react";
import {
  mcpClientSnippets,
  type McpClientSnippets,
  type McpConnection,
} from "@shared/mcpConnect";
import { api } from "../lib/api";
import { writeClipboard } from "../lib/clipboard";
import { useConfirm } from "../lib/confirm";
import { useModalChrome } from "../lib/useModalChrome";
import { Icon } from "./Icon";

type TokenRecord = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
};

type Props = {
  onClose: () => void;
};

type ClientId =
  | "cursor"
  | "claude"
  | "chatgpt"
  | "gemini"
  | "gemini-cli"
  | "antigravity"
  | "codex"
  | "grok"
  | "vscode";

type ClientAction = {
  href: string;
  label: string;
  external?: boolean;
};

type ClientConfig = {
  label: string;
  value: string;
  multiline?: boolean;
  actions?: ClientAction[];
};

const CLIENTS: readonly { id: ClientId; label: string; hint: string }[] = [
  { id: "cursor", label: "Cursor", hint: "설치 후 Connect" },
  { id: "claude", label: "Claude", hint: "웹에서 바로 추가" },
  { id: "chatgpt", label: "ChatGPT", hint: "Developer mode" },
  { id: "gemini", label: "Gemini", hint: "웹에서 주소 추가" },
  { id: "gemini-cli", label: "Gemini CLI", hint: "터미널에서 인증" },
  { id: "antigravity", label: "Antigravity", hint: "App·IDE·CLI" },
  { id: "codex", label: "Codex", hint: "터미널 명령 한 줄" },
  { id: "grok", label: "Grok", hint: "터미널 명령 한 줄" },
  { id: "vscode", label: "VS Code", hint: "앱에서 설치" },
];

function clientConfig(snippets: McpClientSnippets, client: ClientId): ClientConfig | null {
  switch (client) {
    case "cursor":
      return {
        label: "Cursor JSON",
        value: snippets.cursorJson,
        multiline: true,
        actions: [
          { href: snippets.cursorInstallUrl, label: "Cursor에 추가", external: true },
          { href: snippets.cursorDeeplink, label: "앱에서 열기" },
        ],
      };
    case "claude":
      return {
        label: "Claude Code 명령",
        value: snippets.claudeCode,
      };
    case "codex":
      return {
        label: "Codex 명령",
        value: snippets.codex,
        multiline: true,
      };
    case "grok":
      return { label: "Grok 명령", value: snippets.grok };
    case "gemini-cli":
      return { label: "Gemini CLI JSON", value: snippets.geminiJson, multiline: true };
    case "antigravity":
      return {
        label: "Antigravity mcp_config.json",
        value: snippets.antigravityJson,
        multiline: true,
      };
    case "vscode":
      return {
        label: "VS Code JSON",
        value: snippets.vscodeJson,
        multiline: true,
        actions: [{ href: snippets.vscodeDeeplink, label: "VS Code에서 열기" }],
      };
    case "chatgpt":
    case "gemini":
      return null;
  }
}

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("ko-KR");
}

function CopyRow({
  label,
  value,
  copiedKey,
  copied,
  onCopy,
  multiline,
}: {
  label: string;
  value: string;
  copiedKey: string;
  copied: string;
  onCopy: (text: string, key: string) => void;
  multiline?: boolean;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {multiline ? (
        <textarea readOnly rows={5} value={value} />
      ) : (
        <div className="row">
          <input readOnly value={value} />
          <button className="btn secondary" type="button" onClick={() => onCopy(value, copiedKey)}>
            {copied === copiedKey ? "복사됨" : "복사"}
          </button>
        </div>
      )}
      {multiline ? (
        <button className="btn secondary" type="button" onClick={() => onCopy(value, copiedKey)}>
          {copied === copiedKey ? "복사됨" : "복사"}
        </button>
      ) : null}
    </div>
  );
}

function ConfigActions({
  actions,
  onUse,
}: {
  actions?: ClientAction[];
  onUse?: () => void;
}) {
  if (!actions?.length) return null;
  return (
    <div className="cursor-install">
      {actions.map((action, index) => (
        <a
          key={action.label}
          className={index === 0 ? "btn" : "btn secondary"}
          href={action.href}
          target={action.external ? "_blank" : undefined}
          rel={action.external ? "noreferrer" : undefined}
          onClick={onUse}
        >
          {action.label}
        </a>
      ))}
    </div>
  );
}

export function McpConnectModal({ onClose }: Props) {
  const confirm = useConfirm();
  const { containerRef } = useModalChrome({ onClose });
  const [client, setClient] = useState<ClientId>("cursor");
  const [url, setUrl] = useState("");
  const [tokens, setTokens] = useState<TokenRecord[]>([]);
  const [legacyKey, setLegacyKey] = useState<string | null>(null);
  const [showLegacy, setShowLegacy] = useState(false);
  const [showLegacyConfig, setShowLegacyConfig] = useState(false);
  const [name, setName] = useState("");
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copyError, setCopyError] = useState("");
  const [copied, setCopied] = useState("");
  const [connections, setConnections] = useState<McpConnection[]>([]);
  const [connecting, setConnecting] = useState<ClientId | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState("");
  const [checkState, setCheckState] = useState<"idle" | "ok" | "empty" | "error">("idle");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [data, status] = await Promise.all([
          api.getMcpConnect(),
          api.getMcpConnections().catch(() => null),
        ]);
        if (cancelled) return;
        setUrl(data.url);
        setTokens(data.tokens);
        setLegacyKey(data.legacyKey);
        if (status) setConnections(status.connections);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "불러오기 실패");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function copy(text: string, key: string) {
    setCopyError("");
    try {
      await writeClipboard(text);
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
      setCopyError(
        "복사하지 못했습니다. 브라우저 클립보드 권한을 확인하거나 표시된 내용을 직접 선택해 복사하세요.",
      );
    }
  }

  function startConnecting(id: ClientId) {
    setConnecting(id);
    setCheckNote("");
    setCheckState("idle");
  }

  function selectClient(id: ClientId) {
    setClient(id);
    setConnecting(null);
    setShowLegacyConfig(false);
    setCheckNote("");
    setCheckState("idle");
  }

  async function checkConnections() {
    setChecking(true);
    setCheckNote("");
    try {
      const status = await api.getMcpConnections();
      setConnections(status.connections);
      if (status.connections.length) {
        const names = [...new Set(status.connections.map((item) => item.name))].join(", ");
        setCheckState("ok");
        setCheckNote(`연결을 확인했습니다: ${names}`);
      } else {
        setCheckState("empty");
        setCheckNote(
          "아직 연결된 앱을 찾지 못했습니다. 앱에서 Connect/로그인을 마친 뒤 다시 확인하세요.",
        );
      }
    } catch (err) {
      setCheckState("error");
      setCheckNote(err instanceof Error ? err.message : "연결 확인에 실패했습니다.");
    } finally {
      setChecking(false);
    }
  }

  async function onCreate() {
    setBusy(true);
    setError("");
    try {
      const { token, record } = await api.createMcpToken(name);
      setFreshToken(token);
      setTokens((prev) => [record, ...prev]);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "토큰 만들기 실패");
    } finally {
      setBusy(false);
    }
  }

  async function onRevoke(token: TokenRecord) {
    const ok = await confirm({
      title: "토큰 폐기",
      message: `「${token.name}」 (${token.prefix}…) 토큰을 폐기할까요? 이 키를 쓰는 클라이언트는 바로 끊깁니다.`,
      confirmLabel: "폐기",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteMcpToken(token.id);
      setTokens((prev) => prev.filter((t) => t.id !== token.id));
      if (freshToken?.startsWith(token.prefix)) setFreshToken(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "폐기 실패");
    }
  }

  const currentClient = CLIENTS.find((item) => item.id === client) ?? CLIENTS[0];
  const oauthSnippets = url ? mcpClientSnippets(url) : null;
  const tokenSnippets = url && freshToken ? mcpClientSnippets(url, freshToken) : null;
  const legacySnippets = url && legacyKey ? mcpClientSnippets(url, legacyKey) : null;
  const oauthConfig = oauthSnippets ? clientConfig(oauthSnippets, client) : null;
  const tokenConfig = tokenSnippets ? clientConfig(tokenSnippets, client) : null;
  const legacyConfig =
    legacySnippets && showLegacyConfig ? clientConfig(legacySnippets, client) : null;

  const connected = connections.length > 0;
  const connectionNames = [...new Set(connections.map((item) => item.name))].slice(0, 4).join(", ");
  const statusLabel = connected ? "연결됨" : connecting ? "인증 중" : "대기 중";
  const statusDetail = connected
    ? connectionNames
    : connecting
      ? `${CLIENTS.find((item) => item.id === connecting)?.label ?? "앱"}에서 허용을 마치면 연결 확인을 누르세요.`
      : "앱을 고르고 연결을 시작하세요.";

  function renderGuide(snippets: McpClientSnippets) {
    switch (client) {
      case "cursor":
        return (
          <>
            <ol className="mcp-steps">
              <li>
                아래 <b>Cursor에서 연결하기</b>를 눌러 설치 화면을 엽니다.
              </li>
              <li>
                Cursor Settings → MCP → tboard에서 <b>Connect / 로그인</b>을 누릅니다.
              </li>
              <li>
                TBoard 소유자 비밀번호를 넣고 <b>연결 허용</b>을 누릅니다.
              </li>
            </ol>
            <div className="cursor-install">
              <a
                className="btn"
                href={snippets.cursorInstallUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => startConnecting("cursor")}
              >
                Cursor에서 연결하기
              </a>
              <a
                className="btn secondary"
                href={snippets.cursorDeeplink}
                onClick={() => startConnecting("cursor")}
              >
                앱에서 열기
              </a>
            </div>
            <p className="hint">
              설치만으로는 끝나지 않습니다. Cursor에서 Connect를 한 번 더 눌러야 로그인 창이 열립니다.
            </p>
          </>
        );
      case "claude":
        return (
          <>
            <p className="desc">Claude.ai와 Claude Code 중 사용하는 쪽을 선택하세요.</p>
            <div className="soft-box">
              <strong>Claude.ai · Desktop · 모바일</strong>
              <ol className="mcp-steps">
                <li>
                  아래 <b>Claude.ai에서 연결하기</b>를 누릅니다.
                </li>
                <li>이름과 MCP 주소가 채워진 것을 확인하고 추가합니다.</li>
                <li>
                  Claude에서 <b>연결</b>을 누른 뒤 TBoard 로그인·허용을 마칩니다.
                </li>
              </ol>
              <div className="cursor-install">
                <a
                  className="btn"
                  href={snippets.claudeConnectorUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => startConnecting("claude")}
                >
                  Claude.ai에서 연결하기
                </a>
              </div>
              <p className="hint">채팅에 명령을 입력할 필요가 없습니다.</p>
            </div>
            <div className="soft-box">
              <strong>Claude Code</strong>
              <ol className="mcp-steps">
                <li>아래 명령을 복사해 터미널에서 한 번 실행합니다.</li>
                <li>서버 추가 뒤 열린 브라우저에서 로그인·허용을 마칩니다.</li>
              </ol>
              <CopyRow
                label="Claude Code 명령"
                value={snippets.claudeCode}
                copiedKey="claude-code-oauth"
                copied={copied}
                onCopy={(text, key) => {
                  startConnecting("claude");
                  void copy(text, key);
                }}
              />
              <p className="hint">채팅창이 아니라 터미널에서 실행하는 명령입니다.</p>
            </div>
          </>
        );
      case "chatgpt":
        return (
          <>
            <ol className="mcp-steps">
              <li>
                ChatGPT에서 Settings → Security and login → <b>Developer mode</b>를 켭니다.
              </li>
              <li>Plugins/Apps에서 아래 MCP 주소로 앱을 만듭니다.</li>
              <li>TBoard 로그인 창에서 소유자 비밀번호로 허용합니다.</li>
            </ol>
            <CopyRow
              label="MCP 주소"
              value={url}
              copiedKey="chatgpt-url"
              copied={copied}
              onCopy={(text, key) => {
                startConnecting("chatgpt");
                void copy(text, key);
              }}
            />
          </>
        );
      case "gemini":
        return (
          <>
            <ol className="mcp-steps">
              <li>
                아래 <b>Gemini에서 연결하기</b>를 열고 <b>Connected Apps</b>로 이동합니다.
              </li>
              <li>
                <b>Custom apps</b>에 아래 MCP 주소를 넣고 <b>Next</b>를 누릅니다.
              </li>
              <li>TBoard 로그인·허용을 마치면 Gemini 앱과 모바일에서 사용할 수 있습니다.</li>
            </ol>
            <div className="cursor-install">
              <a
                className="btn"
                href={snippets.geminiAppsUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => startConnecting("gemini")}
              >
                Gemini에서 연결하기
              </a>
            </div>
            <CopyRow
              label="MCP 주소"
              value={url}
              copiedKey="gemini-url"
              copied={copied}
              onCopy={(text, key) => {
                startConnecting("gemini");
                void copy(text, key);
              }}
            />
            <p className="hint">
              현재 미국·만 18세 이상·개인 Google 계정·영어·Gemini 사용 기록 보관이 필요합니다.
            </p>
          </>
        );
      case "gemini-cli":
        return (
          <>
            <ol className="mcp-steps">
              <li>아래 명령을 복사해 터미널에서 한 번 실행합니다.</li>
              <li>
                Gemini CLI를 열고 <code>/mcp auth tboard</code>를 실행합니다.
              </li>
              <li>브라우저에서 TBoard 로그인·허용을 마칩니다.</li>
            </ol>
            <CopyRow
              label="Gemini CLI 명령"
              value={snippets.geminiCli}
              copiedKey="gemini-cli-oauth"
              copied={copied}
              onCopy={(text, key) => {
                startConnecting("gemini-cli");
                void copy(text, key);
              }}
            />
            <p className="hint">채팅창이 아니라 터미널에서 실행하는 명령입니다.</p>
          </>
        );
      case "antigravity":
        return (
          <>
            <p className="desc">App·IDE·CLI가 같은 MCP 설정 파일을 사용합니다.</p>
            <div className="soft-box">
              <strong>Antigravity CLI</strong>
              <ol className="mcp-steps">
                <li>아래 명령을 복사해 터미널에서 실행합니다.</li>
                <li>
                  <code>agy</code>를 열고 <code>/mcp</code>에서 tboard를 선택한 뒤{" "}
                  <b>Authenticate</b>를 누릅니다.
                </li>
              </ol>
              <CopyRow
                label="Antigravity CLI 명령"
                value={snippets.antigravityCli}
                copiedKey="antigravity-cli-oauth"
                copied={copied}
                onCopy={(text, key) => {
                  startConnecting("antigravity");
                  void copy(text, key);
                }}
              />
            </div>
            <div className="soft-box">
              <strong>Antigravity App · IDE</strong>
              <ol className="mcp-steps">
                <li>
                  MCP Servers 설정에서 <code>mcp_config.json</code>을 열고 아래 내용을
                  추가합니다.
                </li>
                <li>
                  tboard 옆 <b>Authenticate</b>를 누르고 브라우저 로그인·허용을 마칩니다.
                </li>
              </ol>
              <CopyRow
                label="mcp_config.json"
                value={snippets.antigravityJson}
                copiedKey="antigravity-json-oauth"
                copied={copied}
                onCopy={(text, key) => {
                  startConnecting("antigravity");
                  void copy(text, key);
                }}
                multiline
              />
              <p className="hint">
                공통 설정 파일: <code>~/.gemini/config/mcp_config.json</code>
              </p>
            </div>
          </>
        );
      case "codex":
        return (
          <>
            <ol className="mcp-steps">
              <li>아래 명령을 복사해 터미널에서 한 번 실행합니다.</li>
              <li>서버 추가 뒤 열린 브라우저에서 로그인·허용을 마칩니다.</li>
            </ol>
            <CopyRow
              label="Codex 명령"
              value={snippets.codex}
              copiedKey="codex-oauth"
              copied={copied}
              onCopy={(text, key) => {
                startConnecting("codex");
                void copy(text, key);
              }}
            />
            <p className="hint">
              채팅창이 아니라 터미널에서 실행하는 명령입니다. 브라우저가 열리지 않으면{" "}
              <code>codex mcp login tboard</code>를 실행하세요.
            </p>
          </>
        );
      case "grok":
        return (
          <>
            <ol className="mcp-steps">
              <li>아래 명령을 복사해 터미널에서 실행한 뒤 Grok을 엽니다.</li>
              <li>
                <code>/mcps</code>에서 tboard를 선택하고 <b>i</b>를 눌러 브라우저
                로그인·허용을 마칩니다.
              </li>
            </ol>
            <CopyRow
              label="Grok 명령"
              value={snippets.grok}
              copiedKey="grok-oauth"
              copied={copied}
              onCopy={(text, key) => {
                startConnecting("grok");
                void copy(text, key);
              }}
            />
          </>
        );
      case "vscode":
        return (
          <>
            <ol className="mcp-steps">
              <li>
                아래 <b>VS Code에서 연결하기</b>를 눌러 TBoard를 추가합니다.
              </li>
              <li>로그인·허용 창에서 소유자 비밀번호로 연결을 마칩니다.</li>
            </ol>
            <div className="cursor-install">
              <a
                className="btn"
                href={snippets.vscodeDeeplink}
                onClick={() => startConnecting("vscode")}
              >
                VS Code에서 연결하기
              </a>
            </div>
            <p className="hint">
              버튼이 열리지 않으면 VS Code 설치를 확인하고, 직접 설정의 JSON을 사용하세요.
            </p>
          </>
        );
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={containerRef as RefObject<HTMLDivElement>}
        className="panel modal mcp-modal form-stack"
        role="dialog"
        aria-modal="true"
        aria-label="MCP 연결"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mcp-heading">
          <div>
            <h2>MCP 연결</h2>
            <p className="desc">
              연결할 앱을 고르면 그 방법만 보여드립니다. 연결된 앱은 <strong>오너 권한</strong>으로
              보드를 읽고 씁니다.
            </p>
          </div>
          <button className="btn secondary mcp-close" type="button" aria-label="닫기" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>

        <div className="mcp-app-grid" role="group" aria-label="연결할 앱 선택">
          {CLIENTS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={client === item.id ? "mcp-app on" : "mcp-app"}
              aria-pressed={client === item.id}
              onClick={() => selectClient(item.id)}
            >
              <strong>{item.label}</strong>
              <span>{item.hint}</span>
            </button>
          ))}
        </div>

        <div
          className={`mcp-status${connected ? " ok" : connecting ? " wait" : ""}`}
          role="status"
          aria-live="polite"
        >
          <span className="mcp-status-dot" aria-hidden="true" />
          <strong>{statusLabel}</strong>
          <span className="mcp-status-text">{statusDetail}</span>
          <button
            className="btn secondary"
            type="button"
            disabled={checking}
            onClick={() => void checkConnections()}
          >
            {checking ? "확인 중…" : "연결 확인"}
          </button>
        </div>
        {checkNote ? (
          <p
            className={checkState === "error" ? "error" : checkState === "empty" ? "warn" : "hint"}
            role="status"
          >
            {checkNote}
          </p>
        ) : null}

        {connections.length ? (
          <ul className="mcp-connections">
            {connections.map((connection) => (
              <li key={connection.id}>
                <div>
                  <strong>{connection.name}</strong>
                  <span className="muted">
                    {connection.kind === "oauth" ? "로그인 연결" : "API 토큰"}
                    {connection.kind === "oauth"
                      ? ` · 연결 허용 ${formatDate(connection.connectedAt)}`
                      : ` · 최근 사용 ${formatDate(connection.lastUsedAt)}`}
                  </span>
                </div>
                <span className="mcp-badge">연결됨</span>
              </li>
            ))}
          </ul>
        ) : null}

        {error ? <p className="error">{error}</p> : null}
        {copyError ? (
          <p className="error" role="alert">
            {copyError}
          </p>
        ) : null}
        <p className="sr-only" role="status" aria-live="polite">
          {copied ? "클립보드에 복사했습니다." : ""}
        </p>

        {!oauthSnippets ? <p className="hint">불러오는 중…</p> : null}

        {oauthSnippets ? (
          <section className="mcp-guide" aria-label={`${currentClient.label} 연결 방법`}>
            <h3>{currentClient.label} 연결</h3>
            {renderGuide(oauthSnippets)}
          </section>
        ) : null}

        {oauthConfig && client !== "grok" && client !== "antigravity" ? (
          <details className="mcp-more">
            <summary>{currentClient.label} 직접 설정</summary>
            <p className="hint">로그인 연결용 설정입니다. 토큰 없이 MCP 주소만 사용합니다.</p>
            <CopyRow
              label={oauthConfig.label}
              value={oauthConfig.value}
              copiedKey={`oauth-${client}`}
              copied={copied}
              onCopy={(text, key) => void copy(text, key)}
              multiline={oauthConfig.multiline}
            />
          </details>
        ) : null}

        <details className="mcp-more">
          <summary>토큰으로 직접 설정 (고급)</summary>
          <div className="mcp-more-body">
            <p className="hint">
              CLI·기존 JSON 설정용입니다. 새로 만든 토큰은 <strong>만들 때 한 번만</strong>
              보입니다.
            </p>

            {legacyKey ? (
              <div className="soft-box">
                <p className="hint">
                  wrangler <code>MCP_API_KEY</code> · 오너만 볼 수 있습니다.
                </p>
                <div className="field">
                  <label htmlFor="mcp-legacy-key">서버 키</label>
                  <div className="row">
                    <input
                      id="mcp-legacy-key"
                      readOnly
                      type={showLegacy ? "text" : "password"}
                      value={legacyKey}
                      autoComplete="off"
                    />
                    <button
                      className="btn secondary"
                      type="button"
                      onClick={() => setShowLegacy((value) => !value)}
                    >
                      {showLegacy ? "숨기기" : "보기"}
                    </button>
                    <button
                      className="btn secondary"
                      type="button"
                      onClick={() => void copy(legacyKey, "legacy")}
                    >
                      {copied === "legacy" ? "복사됨" : "복사"}
                    </button>
                  </div>
                </div>
                {!showLegacyConfig ? (
                  <button
                    className="btn secondary"
                    type="button"
                    onClick={() => setShowLegacyConfig(true)}
                  >
                    선택한 앱 설정에 넣기
                  </button>
                ) : legacyConfig ? (
                  <div className="mcp-nested">
                    <p className="hint">
                      {currentClient.label} 설정입니다. 서버 키가 그대로 들어갑니다.
                    </p>
                    <CopyRow
                      label={legacyConfig.label}
                      value={legacyConfig.value}
                      copiedKey={`legacy-${client}`}
                      copied={copied}
                      onCopy={(text, key) => void copy(text, key)}
                      multiline={legacyConfig.multiline}
                    />
                    <ConfigActions
                      actions={legacyConfig.actions}
                      onUse={() => startConnecting(client)}
                    />
                  </div>
                ) : (
                  <p className="hint">이 앱은 로그인 연결을 사용하세요.</p>
                )}
              </div>
            ) : (
              <p className="hint">
                wrangler <code>MCP_API_KEY</code>가 없습니다. 아래에서 토큰을 만들거나{" "}
                <code>npx wrangler secret put MCP_API_KEY</code>로 넣으세요.
              </p>
            )}

            <div className="row token-create">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="이름 (예: Cursor)"
                maxLength={64}
                aria-label="토큰 이름"
              />
              <button className="btn" type="button" disabled={busy} onClick={() => void onCreate()}>
                {busy ? "만드는 중…" : "토큰 만들기"}
              </button>
            </div>

            {tokenSnippets && freshToken ? (
              <div className="soft-box fresh-token">
                <p className="warn">이 값은 지금만 복사하세요. 모든 보드를 읽고 지울 수 있습니다.</p>
                <CopyRow
                  label="토큰"
                  value={freshToken}
                  copiedKey="pat"
                  copied={copied}
                  onCopy={(text, key) => void copy(text, key)}
                />
                {tokenConfig ? (
                  <>
                    <p className="hint">{currentClient.label}에 이 토큰을 넣은 설정입니다.</p>
                    <CopyRow
                      label={tokenConfig.label}
                      value={tokenConfig.value}
                      copiedKey={`token-${client}`}
                      copied={copied}
                      onCopy={(text, key) => void copy(text, key)}
                      multiline={tokenConfig.multiline}
                    />
                    <ConfigActions
                      actions={tokenConfig.actions}
                      onUse={() => startConnecting(client)}
                    />
                  </>
                ) : (
                  <p className="hint">이 앱은 위 로그인 연결을 사용하세요.</p>
                )}
              </div>
            ) : null}

            {tokens.length === 0 ? (
              <p className="hint">발급한 토큰이 없습니다.</p>
            ) : (
              <ul className="token-list">
                {tokens.map((token) => (
                  <li key={token.id}>
                    <div>
                      <strong>{token.name}</strong>
                      <span className="prefix">{token.prefix}…</span>
                      <span className="muted">
                        {new Date(token.createdAt).toLocaleDateString("ko-KR")}
                        {token.lastUsedAt
                          ? ` · 최근 ${new Date(token.lastUsedAt).toLocaleDateString("ko-KR")}`
                          : " · 미사용"}
                      </span>
                    </div>
                    <button className="btn danger" type="button" onClick={() => void onRevoke(token)}>
                      폐기
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>

        <div className="modal-actions mcp-actions">
          <button className="btn secondary" type="button" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
      <style>{`
        .mcp-modal { width: min(620px, 100%); }
        .mcp-heading {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 0.75rem;
        }
        .mcp-heading > div { min-width: 0; }
        .mcp-modal .desc { margin: 0.25rem 0 0; color: var(--muted); font-size: var(--text-sm); line-height: 1.45; }
        .mcp-close.btn {
          flex: 0 0 auto;
          width: 2.5rem;
          height: 2.5rem;
          min-height: 2.5rem;
          padding: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          line-height: 1;
        }
        .mcp-app-grid {
          display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.45rem;
        }
        .mcp-app {
          border: 1px solid var(--border); background: var(--box-muted); border-radius: 14px;
          padding: 0.65rem 0.6rem; text-align: left; cursor: pointer; display: grid; gap: 0.15rem;
          color: var(--ink); font: inherit;
        }
        .mcp-app strong { font-size: var(--text-base); line-height: 1.25; }
        .mcp-app span { color: var(--muted); font-size: var(--text-xs); line-height: 1.3; }
        .mcp-app.on {
          border-color: var(--accent); background: rgba(15,118,110,0.08);
          box-shadow: 0 0 0 1px var(--accent);
        }
        .mcp-app:focus-visible { outline: none; box-shadow: var(--focus-ring); }
        .mcp-status {
          display: flex; align-items: center; flex-wrap: wrap; gap: 0.45rem 0.6rem;
          padding: 0.65rem 0.75rem; border: 1px solid var(--border); border-radius: 14px;
          background: var(--box-muted);
        }
        .mcp-status-dot {
          width: 0.55rem; height: 0.55rem; border-radius: 50%; background: #a8a29e; flex: none;
        }
        .mcp-status.ok .mcp-status-dot { background: var(--accent); }
        .mcp-status.wait .mcp-status-dot { background: #d97706; }
        .mcp-status-text { color: var(--muted); font-size: var(--text-sm); line-height: 1.35; flex: 1; min-width: 12rem; }
        .mcp-status .btn { margin-left: auto; }
        .mcp-guide { display: grid; gap: 0.7rem; border-top: 1px solid var(--border); padding-top: 1rem; }
        .mcp-guide h3 { margin: 0; font-size: var(--text-lg); line-height: 1.25; }
        .mcp-steps {
          margin: 0; padding-left: 1.25rem; display: grid; gap: 0.3rem;
          color: var(--ink); font-size: var(--text-base); line-height: 1.5;
        }
        .mcp-connections { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.4rem; }
        .mcp-connections li {
          display: flex; justify-content: space-between; gap: 0.75rem; align-items: center;
          padding: 0.55rem 0.7rem; border: 1px solid var(--border); border-radius: 12px;
          background: var(--box-muted);
        }
        .mcp-badge { color: var(--accent); font-weight: 700; font-size: var(--text-sm); white-space: nowrap; }
        .mcp-more {
          border: 1px solid var(--border); border-radius: 12px;
          padding: 0 0.75rem; background: var(--box-muted);
        }
        .mcp-more summary {
          min-height: var(--control-h);
          display: flex;
          align-items: center;
          cursor: pointer;
          font-weight: 700;
          font-size: var(--text-base);
          line-height: 1.2;
        }
        .mcp-more[open] { padding-bottom: 0.75rem; }
        .mcp-more[open] summary { margin-bottom: 0.6rem; }
        .mcp-more-body { display: grid; gap: 0.7rem; margin-top: 0.6rem; }
        .mcp-nested { display: grid; gap: 0.55rem; margin-top: 0.5rem; }
        .mcp-modal .soft-box { display: grid; gap: 0.55rem; }
        .mcp-modal .soft-box > .hint { margin: 0; }
        .mcp-modal a.btn { display: inline-flex; align-items: center; justify-content: center; text-decoration: none; }
        .mcp-modal .cursor-install { display: flex; flex-wrap: wrap; gap: 0.45rem; }
        .mcp-modal .hint { font-size: var(--text-sm); color: var(--muted); line-height: 1.5; }
        .mcp-modal .warn { color: var(--accent-2); font-weight: 600; margin: 0; font-size: var(--text-base); }
        .mcp-modal .row { display: flex; align-items: center; gap: 0.5rem; }
        .mcp-modal .row input { flex: 1; min-width: 0; }
        .mcp-modal textarea { width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--text-xs); line-height: 1.45; }
        .mcp-modal .token-create { margin: 0.25rem 0 0.35rem; }
        .mcp-modal .fresh-token { display: grid; gap: 0.65rem; margin-bottom: 0.5rem; }
        .mcp-modal .token-list { list-style: none; padding: 0; margin: 0.4rem 0 0; display: grid; gap: 0.45rem; }
        .mcp-modal .token-list li {
          display: flex; justify-content: space-between; gap: 0.75rem; align-items: center;
          padding: 0.65rem 0.75rem; border: 1px solid var(--border); border-radius: 12px; background: var(--box-muted);
        }
        .mcp-modal .prefix { display: inline-block; margin-left: 0.4rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: var(--text-sm); }
        .mcp-modal .muted { display: block; color: var(--muted); font-size: var(--text-sm); line-height: 1.35; }
        .mcp-modal code { font-size: 0.85em; }
        @media (max-width: 520px) {
          .mcp-app-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .mcp-status .btn { margin-left: 0; }
        }
      `}</style>
    </div>
  );
}