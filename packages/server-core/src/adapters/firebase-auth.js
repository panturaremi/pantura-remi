// Verifikasi ID token Firebase dengan kunci publik Google. Tidak butuh service account.
const JWKS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let cache = { keys: [], until: 0 };

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (s) => JSON.parse(new TextDecoder().decode(bytes(s)));

export async function verifyFirebaseToken(token, projectId, { fetcher = (...a) => fetch(...a), now = Date.now() } = {}) {
  try {
    const [h, p, sig] = String(token).split(".");
    const header = json(h), claims = json(p), sec = now / 1000;
    if (header.alg !== "RS256" || claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (!claims.sub || claims.exp <= sec || claims.iat > sec + 60) return null;
    if (now > cache.until || !cache.keys.some((k) => k.kid === header.kid)) {
      const res = await fetcher(JWKS);
      cache = { keys: (await res.json()).keys, until: now + 3600000 };
    }
    const jwk = cache.keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytes(sig), new TextEncoder().encode(`${h}.${p}`));
    return valid ? { id: claims.sub, name: String(claims.name || (claims.email || "Pemain").split("@")[0]).slice(0, 16) } : null;
  } catch {
    return null;
  }
}
