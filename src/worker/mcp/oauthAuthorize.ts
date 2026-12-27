import {
  AuthorizationError,
  type AuthRequest,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import {
  decodeBase64Url,
  signPayload,
  timingSafeEqual,
  verifySignedPayload,
} from "@shared/utils";
import {
  cookieFromRequest,
  getSessionSecret,
  isOwnerRequest,
  mintOwnerSessionToken,
  ownerSessionSetCookieHeader,
  verifyOwnerPassword,
} from "../lib/auth";
import { consumeAuthAttempt, requestClientKey } from "../lib/rateLimit";

const CSRF_COOKIE = "tboard_oauth_csrf";
const MCP_SCOPE = "mcp";

type OAuthEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function b64urlJson(value: unknown): string {
  const json = JSON.stringify(value);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function jsonFromB64url(raw: string): unknown {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(raw)));
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function csrfSetCookie(token: string, requestUrl: string): string {
  const secure = new URL(requestUrl).protocol === "https:";
  const parts = [`${CSRF_COOKIE}=${token}`, "Path=/oauth/authorize", "HttpOnly", "SameSite=Lax", "Max-Age=600"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function grantedScopes(requested: string[]): string[] {
  if (requested.length === 0 || requested.includes(MCP_SCOPE)) return [MCP_SCOPE];
  const filtered = requested.filter((scope) => scope === MCP_SCOPE);
  return filtered.length ? filtered : [MCP_SCOPE];
}

function errorRedirect(request: AuthRequest, code: string, description?: string): Response {
  const redirect = new URL(request.redirectUri);
  redirect.searchParams.set("error", code);
  if (description) redirect.searchParams.set("error_description", description);
  if (request.state) redirect.searchParams.set("state", request.state);
  if (request.issuer) redirect.searchParams.set("iss", request.issuer);
  return Response.redirect(redirect.toString(), 302);
}

function htmlPage(
  title: string,
  body: string,
  extraHeaders?: HeadersInit,
  status = 200,
): Response {
  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,600;9..40,700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg: #f3eee4;
      --ink: #1c1917;
      --muted: #6f675e;
      --accent: #0f766e;
      --accent-2: #c2410c;
      --box: #fffdf9;
      --border: rgba(28, 25, 23, 0.12);
      --font: "DM Sans", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: var(--font);
      color: var(--ink);
      background:
        radial-gradient(900px 500px at 10% -10%, #fde68a44, transparent 60%),
        radial-gradient(700px 400px at 100% 0%, #99f6e444, transparent 55%),
        linear-gradient(180deg, var(--bg), #e7dfd0);
      display: grid;
      place-items: center;
      padding: 1.5rem 1rem 3rem;
    }
    .card {
      width: min(32rem, 100%);
      background: var(--box);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 1.5rem 1.4rem 1.3rem;
      box-shadow: 0 14px 40px rgba(28, 25, 23, 0.08);
    }
    .brand { font-family: var(--font); color: var(--accent); font-size: 1.8rem; margin: 0; font-weight: 700; letter-spacing: -0.02em; }
    h1 { font-size: 1.15rem; margin: 0.35rem 0 0.75rem; }
    p { color: var(--muted); line-height: 1.55; margin: 0 0 0.75rem; }
    .meta {
      background: rgba(15, 118, 110, 0.08);
      border-radius: 12px;
      padding: 0.85rem 1rem;
      margin: 1rem 0;
      font-size: 0.92rem;
    }
    .meta p { margin: 0.2rem 0; color: var(--ink); }
    .meta a { color: var(--accent); }
    label { display: block; font-weight: 600; font-size: 0.82rem; margin-bottom: 0.35rem; }
    input[type="password"] {
      width: 100%;
      height: 2.75rem;
      border-radius: 12px;
      border: 1px solid var(--border);
      padding: 0 0.8rem;
      font: inherit;
      background: #fff;
    }
    .error { color: var(--accent-2); font-weight: 600; }
    .actions { display: flex; gap: 0.5rem; margin-top: 1.1rem; flex-wrap: wrap; }
    button {
      appearance: none;
      border: 0;
      border-radius: 999px;
      height: 2.75rem;
      padding: 0 1.15rem;
      font: inherit;
      font-weight: 650;
      cursor: pointer;
    }
    .allow { background: var(--accent); color: #fff; flex: 1; }
    .deny { background: transparent; border: 1px solid var(--border); color: var(--ink); }
  </style>
</head>
<body>
  ${body}
</body>
</html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

async function signAuthRequest(request: AuthRequest, env: Env): Promise<string> {
  const payload = b64urlJson(request);
  const sig = await signPayload(payload, getSessionSecret(env));
  return `${payload}.${sig}`;
}

async function readSignedAuthRequest(blob: string, env: Env): Promise<AuthRequest | null> {
  const idx = blob.lastIndexOf(".");
  if (idx < 0) return null;
  const payload = blob.slice(0, idx);
  const sig = blob.slice(idx + 1);
  if (!(await verifySignedPayload(payload, sig, getSessionSecret(env)))) return null;
  try {
    const parsed = jsonFromB64url(payload) as AuthRequest;
    if (!parsed?.clientId || !parsed.redirectUri) return null;
    return parsed;
  } catch {
    return null;
  }
}

function consentBody(opts: {
  clientName: string;
  clientUri?: string;
  redirectUri: string;
  signed: string;
  csrf: string;
  needPassword: boolean;
  error?: string;
}): string {
  const host = (() => {
    try {
      return new URL(opts.redirectUri).origin;
    } catch {
      return opts.redirectUri;
    }
  })();
  const site = opts.clientUri
    ? `<p><strong>사이트</strong> <a href="${escapeHtml(opts.clientUri)}" rel="noopener noreferrer">${escapeHtml(opts.clientUri)}</a></p>`
    : "";
  const password = opts.needPassword
    ? `<div style="margin-top:1rem">
        <label for="password">소유자 비밀번호</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required />
      </div>`
    : "";
  const err = opts.error ? `<p class="error">${escapeHtml(opts.error)}</p>` : "";
  return `<div class="card">
    <p class="brand">TBoard</p>
    <h1>MCP 연결 허용</h1>
    <p><strong>${escapeHtml(opts.clientName)}</strong>가 TBoard 보드를 읽고, 글을 쓰고, 지울 수 있습니다. 오너 권한입니다.</p>
    <div class="meta">
      <p><strong>돌아갈 주소</strong> ${escapeHtml(host)}</p>
      ${site}
    </div>
    ${err}
    <form method="post" action="/oauth/authorize">
      <input type="hidden" name="oauth" value="${escapeHtml(opts.signed)}" />
      <input type="hidden" name="csrf" value="${escapeHtml(opts.csrf)}" />
      ${password}
      <div class="actions">
        <button class="deny" type="submit" name="decision" value="deny">거부</button>
        <button class="allow" type="submit" name="decision" value="allow">연결 허용</button>
      </div>
    </form>
  </div>`;
}

export async function handleOauthAuthorize(
  request: Request,
  env: OAuthEnv,
): Promise<Response> {
  if (request.method === "GET") {
    let oauthReq: AuthRequest;
    try {
      oauthReq = await env.OAUTH_PROVIDER.parseAuthRequest(request);
    } catch (error) {
      if (error instanceof AuthorizationError) {
        if (!error.redirectUri) {
          return htmlPage("연결할 수 없습니다", `<div class="card"><p class="brand">TBoard</p><h1>잘못된 요청</h1><p>${escapeHtml(error.description)}</p></div>`);
        }
        const redirect = new URL(error.redirectUri);
        redirect.searchParams.set("error", error.code);
        redirect.searchParams.set("error_description", error.description);
        if (error.state) redirect.searchParams.set("state", error.state);
        if (error.issuer) redirect.searchParams.set("iss", error.issuer);
        return Response.redirect(redirect.toString(), 302);
      }
      throw error;
    }

    const client = await env.OAUTH_PROVIDER.lookupClient(oauthReq.clientId);
    if (!client) {
      return htmlPage("연결할 수 없습니다", `<div class="card"><p class="brand">TBoard</p><h1>알 수 없는 클라이언트</h1><p>이 앱은 TBoard MCP에 등록되어 있지 않습니다.</p></div>`);
    }

    const csrf = randomToken();
    const signed = await signAuthRequest(oauthReq, env);
    const owner = await isOwnerRequest(request, env);
    return htmlPage(
      "TBoard MCP 연결",
      consentBody({
        clientName: client.clientName || "MCP 클라이언트",
        clientUri: client.clientUri,
        redirectUri: oauthReq.redirectUri,
        signed,
        csrf,
        needPassword: !owner,
      }),
      { "Set-Cookie": csrfSetCookie(csrf, request.url) },
    );
  }

  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, POST" } });
  }

  const form = await request.formData();
  const csrfForm = String(form.get("csrf") || "");
  const csrfCookie = cookieFromRequest(request, CSRF_COOKIE) || "";
  if (
    !csrfForm ||
    !csrfCookie ||
    csrfForm.length !== csrfCookie.length ||
    !timingSafeEqual(csrfForm, csrfCookie)
  ) {
    return htmlPage("연결할 수 없습니다", `<div class="card"><p class="brand">TBoard</p><h1>만료된 요청</h1><p>페이지를 새로고침한 뒤 다시 허용해 주세요.</p></div>`);
  }

  const oauthReq = await readSignedAuthRequest(String(form.get("oauth") || ""), env);
  if (!oauthReq) {
    return htmlPage("연결할 수 없습니다", `<div class="card"><p class="brand">TBoard</p><h1>잘못된 요청</h1><p>인증 정보가 손상되었습니다. 클라이언트에서 다시 연결해 주세요.</p></div>`);
  }

  const decision = String(form.get("decision") || "");
  if (decision === "deny") {
    return errorRedirect(oauthReq, "access_denied", "The user denied the request");
  }
  if (decision !== "allow") {
    return htmlPage("연결할 수 없습니다", `<div class="card"><p class="brand">TBoard</p><h1>잘못된 요청</h1><p>허용 또는 거부를 선택해 주세요.</p></div>`);
  }

  let owner = await isOwnerRequest(request, env);
  const extraCookies: string[] = [];
  if (!owner) {
    const limited = await consumeAuthAttempt(
      env,
      `oauth-password:${requestClientKey(request)}`,
    );
    if (!limited.allowed) {
      return htmlPage(
        "TBoard MCP 연결",
        `<div class="card"><p class="brand">TBoard</p><h1>시도 횟수 초과</h1><p>비밀번호 확인 요청이 너무 많습니다. ${limited.retryAfter}초 후 다시 시도해 주세요.</p></div>`,
        { "Retry-After": String(limited.retryAfter) },
        429,
      );
    }
    const password = String(form.get("password") || "");
    if (!(await verifyOwnerPassword(env, password))) {
      const client = await env.OAUTH_PROVIDER.lookupClient(oauthReq.clientId);
      const csrf = randomToken();
      const signed = await signAuthRequest(oauthReq, env);
      return htmlPage(
        "TBoard MCP 연결",
        consentBody({
          clientName: client?.clientName || "MCP 클라이언트",
          clientUri: client?.clientUri,
          redirectUri: oauthReq.redirectUri,
          signed,
          csrf,
          needPassword: true,
          error: "비밀번호가 올바르지 않습니다.",
        }),
        { "Set-Cookie": csrfSetCookie(csrf, request.url) },
      );
    }
    const session = await mintOwnerSessionToken(env);
    extraCookies.push(ownerSessionSetCookieHeader(session, request.url));
    owner = true;
  }

  const client = await env.OAUTH_PROVIDER.lookupClient(oauthReq.clientId);
  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: oauthReq,
    userId: "owner",
    metadata: {
      label: "TBoard MCP",
      clientName: client?.clientName || "MCP 클라이언트",
    },
    scope: grantedScopes(oauthReq.scope),
    props: { source: "oauth", userId: "owner" },
  });

  const headers = new Headers({ Location: redirectTo });
  for (const cookie of extraCookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}
