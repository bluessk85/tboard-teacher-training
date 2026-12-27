import { asGuestRole, asVisibility, isEditShareEnabled, isViewShareEnabled } from "@shared/boardAccess";
import { BoardRepo } from "../db/repo";
import { boardSettingsFromRow } from "./share";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export type ShareMeta = {
  title: string;
  description: string;
  canonical: string;
  image: string;
};

/** Build share/preview meta for a board slug (crawlers don't run JS). */
export async function resolveBoardShareMeta(
  env: Env,
  requestUrl: URL,
  slug: string,
): Promise<ShareMeta> {
  const origin = requestUrl.origin;
  // Always ASCII-safe path for external validators (Classroom, etc.)
  const canonical = `${origin}/b/${encodeURIComponent(slug)}${requestUrl.search}`;
  const image = `${origin}/og.png`;
  const fallback: ShareMeta = {
    title: "TBoard",
    description: "Cloudflare에서 돌리는 개인 협업 보드",
    canonical,
    image,
  };

  try {
    const row = await new BoardRepo(env.DB).getBoardBySlug(slug);
    if (!row) return fallback;
    const settings = boardSettingsFromRow(row.settings_json);
    const share = requestUrl.searchParams.get("share");
    const shareGrant =
      (share === "view" && isViewShareEnabled(settings)) ||
      ((share === "edit" || share === "submit") &&
        isEditShareEnabled(settings, asGuestRole(row.guest_role)));
    if (asVisibility(row.visibility) === "private" && !shareGrant) {
      return {
        title: "비공개 보드 · TBoard",
        description: "공유 링크가 있는 사람만 볼 수 있습니다.",
        canonical,
        image,
      };
    }
    const name = stripTags(row.title || slug).slice(0, 80) || slug;
    const desc =
      stripTags(row.description || "").slice(0, 160) ||
      `${name} — TBoard에서 함께 보기·편집`;
    return {
      title: `${name} · TBoard`,
      description: desc,
      canonical,
      image,
    };
  } catch {
    return fallback;
  }
}

/** Inject OG/Twitter meta into SPA index.html for link unfurlers. */
export function injectShareMeta(html: string, meta: ShareMeta): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const canonical = escapeHtml(meta.canonical);
  const image = escapeHtml(meta.image);

  const block = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="TBoard" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<link rel="canonical" href="${canonical}" />`,
  ].join("\n    ");

  let out = html.replace(/<title>[^<]*<\/title>/i, "");
  out = out.replace(
    /<meta\s+name=["']description["'][^>]*>\s*/i,
    "",
  );
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `    ${block}\n  </head>`);
  } else {
    out = block + out;
  }
  return out;
}

export async function serveSpaWithShareMeta(
  request: Request,
  env: Env,
  slug: string,
): Promise<Response> {
  const url = new URL(request.url);
  const meta = await resolveBoardShareMeta(env, url, slug);

  // Fetch SPA shell (not the /b/... path — that would recurse into this handler)
  const indexReq = new Request(new URL("/index.html", url.origin), request);
  let assetRes = await env.ASSETS.fetch(indexReq);
  if (!assetRes.ok) {
    assetRes = await env.ASSETS.fetch(new Request(new URL("/", url.origin), request));
  }
  if (!assetRes.ok) {
    return new Response("Not found", { status: 404 });
  }

  const html = injectShareMeta(await assetRes.text(), meta);
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // Crawlers revalidate; browsers still get fresh shell
      "cache-control": "public, max-age=60, must-revalidate",
      "x-content-type-options": "nosniff",
      "referrer-policy": "strict-origin-when-cross-origin",
    },
  });
}
