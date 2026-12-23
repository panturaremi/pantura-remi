export const OTP_TTL_MS = 10 * 60 * 1000;
export const SECURITY_ALERT_COOLDOWN_MS = 5 * 60 * 1000;
export const DEFAULT_OTP_FROM = "otp@panturaremi.my.id";
export const DEFAULT_SECURITY_FROM = "security@panturaremi.my.id";

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sendOtpEmail(env, toEmail, label, otpCode, overrideKey = "", overrideFrom = "") {
  const apiKey = overrideKey || env?.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: "RESEND_API_KEY belum di-set di Worker." };
  const fromAddr = overrideFrom || env?.OTP_FROM_EMAIL || DEFAULT_OTP_FROM;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      from: `Pantura Remi <${fromAddr}>`,
      to: [toEmail],
      subject: "Kode OTP Pantura Remi",
      html: `<p>Halo <b>${escapeHtml(label)}</b>,</p><p>Kode OTP (10 menit): <b>${escapeHtml(otpCode)}</b></p>`,
    }),
  });
  return res.ok ? { ok: true } : { ok: false, error: `Gagal kirim OTP (${res.status}).` };
}
