// Menambahkan token service account ke semua permintaan Firestore.
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const json = (obj) => b64url(new TextEncoder().encode(JSON.stringify(obj)));
const rawFetch = globalThis.fetch.bind(globalThis);

let secret = "";
let cache = { token: "", until: 0 };

async function getToken() {
  if (Date.now() < cache.until) return cache.token;
  const sa = JSON.parse(secret);
  const pem = sa.private_key.replace(/-----[^-]+-----|\s/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const body = `${json({ alg: "RS256", typ: "JWT" })}.${json({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(body));
  const res = await rawFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${body}.${b64url(sig)}` }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(data.error_description || data.error || "token ditolak");
  cache = { token: data.access_token, until: Date.now() + 50 * 60 * 1000 };
  console.log("firestore-auth: token OK");
  return cache.token;
}

export function useServiceAccount(value) {
  if (!value) return console.log("firestore-auth: FIREBASE_SERVICE_ACCOUNT belum di-set");
  secret = value;
  globalThis.fetch = async (input, init = {}) => {
    if (typeof input !== "string" || !input.startsWith("https://firestore.googleapis.com/")) return rawFetch(input, init);
    try {
      const headers = new Headers(init.headers);
      headers.set("Authorization", `Bearer ${await getToken()}`);
      return rawFetch(input, { ...init, headers });
    } catch (e) {
      console.error("firestore-auth gagal:", e.message);
      return rawFetch(input, init);
    }
  };
}
