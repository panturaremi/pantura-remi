import { YUKI_HTML } from "./src/admin/yuki-html.js";
import { handleAdminHttp } from "./src/admin/admin-routes.js";
import { handleAuthHttp } from "./src/auth/auth-routes.js";
import { RANK_TIERS } from "./src/game/rules.js";
import { RemRoomDO } from "./src/game/reveal.js";

export { RemRoomDO };

const BUILD_VER = "pantura-remi-2026.12.26-r24";

// Tambahan panel admin: Logout hanya tampil setelah masuk, tab Katalog disembunyikan.
const ADMIN_EXTRA = '<button id="yk-out" onclick="location.reload()" style="display:none;position:fixed;top:8px;right:8px;width:auto;background:#dc2626;color:#fff">Logout</button><script>(function(){var out=document.getElementById("yk-out");function fix(){var login=document.querySelector("input[type=password]")&&!document.querySelector("#view .row");out.style.display=login?"none":"block";document.querySelectorAll("button").forEach(function(b){if(b.textContent==="Katalog")b.style.display="none"})}new MutationObserver(fix).observe(document.getElementById("view"),{childList:true,subtree:true});fix()})()</script></body>';
const ADMIN_PAGE = YUKI_HTML.replace("</body>", () => ADMIN_EXTRA);

// Info untuk mesin pencari dan logo di halaman game.
const SITE = "https://panturaremi.my.id/";
const TITLE = "Pantura Remi — Game Remi 13 Kartu Online";
const DESC = "Pantura Remi, game kartu remi 13 kartu online untuk 2–4 pemain. Main ranked, classic, room bersama teman, atau lawan bot.";
const HEAD_EXTRA = `<meta name="description" content="${DESC}">
<link rel="canonical" href="${SITE}">
<link rel="icon" href="/logo.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}">
<meta property="og:title" content="${TITLE}">
<meta property="og:description" content="${DESC}">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Pantura Remi","url":"${SITE}"}</script>
<style>.brand::before{content:"";width:34px;height:34px;background:url(/logo.svg) center/contain no-repeat}
.ov .box::before{content:"";display:block;height:110px;margin-bottom:8px;background:url(/logo.svg) center/contain no-repeat}</style>`;

function decorate(response) {
  return new HTMLRewriter()
    .on("title", { element: (e) => { e.setInnerContent(TITLE); } })
    .on("head", { element: (e) => { e.append(HEAD_EXTRA, { html: true }); } })
    .on(".brand", { element: (e) => { e.setInnerContent("Pantura Remi"); } })
    .transform(response);
}

function buildForwardedHeaders(request, env) {
  const headers = new Headers(request.headers);
  headers.set("X-Client-IP", request.headers.get("CF-Connecting-IP") || "0.0.0.0");
  headers.set("X-Geo-Country", request.headers.get("CF-IPCountry") || "ID");
  headers.set("X-Geo-Region", request.headers.get("CF-Region") || "");
  headers.set("X-Geo-City", request.headers.get("CF-IPCity") || "");
  if (env?.RESEND_API_KEY) headers.set("X-Resend-Key", String(env.RESEND_API_KEY));
  if (env?.OTP_FROM_EMAIL) headers.set("X-Otp-From", String(env.OTP_FROM_EMAIL));
  if (env?.SECURITY_FROM_EMAIL) headers.set("X-Security-From", String(env.SECURITY_FROM_EMAIL));
  if (env?.SECURITY_SIGN_SECRET) headers.set("X-Security-Secret", String(env.SECURITY_SIGN_SECRET));
  headers.set("X-Build-Ver", BUILD_VER);
  return headers;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "default-src 'self' 'unsafe-inline' 'unsafe-eval' wss: https:; img-src 'self' data: https:;",
    };

    // Admin hanya dilayani di subdomain khusus. Di alamat lain dianggap tidak ada.
    const adminHost = url.hostname.startsWith("yuki.");
    const adminPath = /^\/(yuki\/?$|api\/admin\/|api\/yuki\/)/.test(url.pathname);
    if (adminPath && !adminHost) return new Response("Not Found", { status: 404, headers: cors });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (url.pathname === "/api/version") {
      // ID versi berubah otomatis setiap deploy.
      return Response.json(
        { ok: true, version: env.CF_VERSION_METADATA?.id || BUILD_VER, tiers: RANK_TIERS },
        { headers: { ...cors, "Cache-Control": "no-store" } }
      );
    }

    if (adminHost && (url.pathname === "/" || url.pathname === "/yuki" || url.pathname === "/yuki/")) {
      return new Response(ADMIN_PAGE, {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", ...cors },
      });
    }

    if (!env.REM_ROOMS) return new Response("Missing REM_ROOMS binding", { status: 500, headers: cors });

    const stub = env.REM_ROOMS.get(env.REM_ROOMS.idFromName("global-v2"));
    const headers = buildForwardedHeaders(request, env);

    if (url.pathname === "/ws" || url.pathname.startsWith("/ws/")) {
      const wsUrl = new URL(request.url);
      wsUrl.searchParams.set("ip", headers.get("X-Client-IP") || "0.0.0.0");
      wsUrl.searchParams.set("country", headers.get("X-Geo-Country") || "ID");
      wsUrl.searchParams.set("region", headers.get("X-Geo-Region") || "");
      wsUrl.searchParams.set("city", headers.get("X-Geo-City") || "");
      if (env?.RESEND_API_KEY) wsUrl.searchParams.set("rk", String(env.RESEND_API_KEY));
      if (env?.SECURITY_FROM_EMAIL) wsUrl.searchParams.set("sf", String(env.SECURITY_FROM_EMAIL));
      if (env?.SECURITY_SIGN_SECRET) wsUrl.searchParams.set("ss", String(env.SECURITY_SIGN_SECRET));
      return stub.fetch(wsUrl.toString(), { headers: request.headers });
    }

    if (url.pathname.startsWith("/api/admin/")) {
      return handleAdminHttp(request, env, stub, headers, cors);
    }

    if (
      url.pathname.startsWith("/api/auth/") ||
      url.pathname.startsWith("/api/security/") ||
      url.pathname === "/api/session/offline" ||
      url.pathname === "/api/otp-status"
    ) {
      return handleAuthHttp(request, env, stub, headers, cors);
    }

    if (url.pathname.startsWith("/api/")) {
      return stub.fetch(new Request(request, { headers }));
    }

    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        const h = new Headers(assetRes.headers);
        h.set("Cache-Control", "no-store, no-cache, must-revalidate");
        Object.entries(cors).forEach(([k, v]) => h.set(k, v));
        const res = new Response(assetRes.body, { status: assetRes.status, headers: h });
        return url.pathname === "/" && assetRes.status === 200 ? decorate(res) : res;
      }
    }

    return new Response("Not Found", { status: 404, headers: cors });
  },
};
