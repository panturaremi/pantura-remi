import { YUKI_HTML } from "./src/admin/yuki-html.js";
import { withStreak } from "./src/admin/panel-streak.js";
import { withTools } from "./src/admin/panel-tools.js";
import { handleAdminHttp } from "./src/admin/admin-routes.js";
import { handleAuthHttp } from "./src/auth/auth-routes.js";
import { RANK_TIERS } from "./src/game/rules.js";
import { RemRoomDO } from "./src/game/room-botpro.js";

export { RemRoomDO };

const BUILD_VER = "pantura-remi-2026.12.26-r25";

// Tambahan panel admin: Logout hanya tampil setelah masuk, tab Katalog disembunyikan.
const ADMIN_EXTRA = '<button id="yk-out" onclick="location.reload()" style="display:none;position:fixed;top:8px;right:8px;width:auto;background:#dc2626;color:#fff">Logout</button><script>(function(){var out=document.getElementById("yk-out");function fix(){var login=document.querySelector("input[type=password]")&&!document.querySelector("#view .row");out.style.display=login?"none":"block";document.querySelectorAll("button").forEach(function(b){if(b.textContent==="Katalog")b.style.display="none"})}new MutationObserver(fix).observe(document.getElementById("view"),{childList:true,subtree:true});fix()})()</script></body>';
const ADMIN_PAGE = withTools(withStreak(YUKI_HTML)).replace("</body>", () => ADMIN_EXTRA);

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

    // API admin hanya dilayani di subdomain khusus. Di alamat lain dianggap tidak ada.
    const adminHost = url.hostname.startsWith("yuki.") || url.hostname.startsWith("store.");
    const adminPath = /^\/api\/(admin|yuki)\//.test(url.pathname);
    if (adminPath && !adminHost) return new Response("Not Found", { status: 404, headers: cors });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (url.pathname === "/api/version") {
      // ID versi berubah otomatis setiap deploy.
      return Response.json(
        { ok: true, version: env.CF_VERSION_METADATA?.id || BUILD_VER, tiers: RANK_TIERS },
        { headers: { ...cors, "Cache-Control": "no-store" } }
      );
    }

    // Isi panel admin, ditampilkan di halaman depan subdomain lewat bingkai.
    if (url.pathname === "/api/admin/panel") {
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
      // /login memakai halaman game yang sama.
      const assetRes = await env.ASSETS.fetch(url.pathname === "/login" ? new Request(new URL("/", url), request) : request);
      if (assetRes.status !== 404) {
        const h = new Headers(assetRes.headers);
        h.set("Cache-Control", "no-store, no-cache, must-revalidate");
        Object.entries(cors).forEach(([k, v]) => h.set(k, v));
        return new Response(assetRes.body, { status: assetRes.status, headers: h });
      }
    }

    return new Response("Not Found", { status: 404, headers: cors });
  },
};
