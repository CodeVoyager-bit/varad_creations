/**
 * OTP delivery for phone verification and password reset.
 *
 * Production: MiniMoth (https://minimoth.dev/docs). MiniMoth generates and checks the code;
 * Better Auth stays the only session authority — MiniMoth's own session tokens are discarded.
 * Development without MINIMOTH_API_KEY: Better Auth generates the code and it is printed to
 * the server console. Production without a key refuses to send instead of pretending.
 */
const API = "https://api.minimoth.dev/v1";
const key = process.env.MINIMOTH_API_KEY;
const isProd = process.env.NODE_ENV === "production";

export const otpMode: "minimoth" | "dev-console" | "unconfigured" = key ? "minimoth" : isProd ? "unconfigured" : "dev-console";

export class OtpSendError extends Error {}

export async function sendOtp(phone: string, devCode: string) {
  if (otpMode === "dev-console") {
    console.info(`\n[dev OTP] ${phone} → ${devCode}\n`);
    return;
  }
  if (otpMode === "unconfigured") throw new OtpSendError("OTP delivery is not configured (MINIMOTH_API_KEY missing).");
  const res = await fetch(`${API}/otp/send`, {
    method: "POST",
    headers: { "X-Api-Key": key!, "Content-Type": "application/json" },
    body: JSON.stringify({ phone }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
    // never log the phone number with the provider error
    console.error("[otp] MiniMoth send failed", res.status, body.code ?? body.error);
    throw new OtpSendError(res.status === 429 ? "Too many codes requested. Try again in 10 minutes." : "Could not send the code. Please try again.");
  }
}

/**
 * Delivery codes are ours, not MiniMoth's: they are also on the customer's order page. MiniMoth only passes
 * them on through its "Auth0 Hook" (WhatsApp first, then a text), which takes 6 digits and nothing else.
 */
const hook = () => ({ url: process.env.MINIMOTH_HOOK_URL, token: process.env.MINIMOTH_HOOK_TOKEN });
export const canSendCodes = () => !isProd || !!(hook().url && hook().token);

export async function sendCode(phone: string, code: string) {
  const { url, token } = hook();
  if (!url || !token) {
    if (isProd) throw new OtpSendError("Codes can’t be sent: MINIMOTH_HOOK_URL or MINIMOTH_HOOK_TOKEN is missing.");
    console.info(`\n[dev delivery code] ${phone} → ${code}\n`);
    return;
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ phone, code }),
    signal: AbortSignal.timeout(10_000),
  }).catch((e: Error) => e);
  if (res instanceof Error || !res.ok) {
    console.error("[otp] delivery code not sent", res instanceof Error ? res.message : res.status);
    throw new OtpSendError("The code couldn’t be sent.");
  }
}

/** Only used when MiniMoth is active (it owns the code). */
export async function verifyOtpWithProvider(phone: string, code: string) {
  if (!/^\d{6}$/.test(code)) return false;
  const res = await fetch(`${API}/otp/verify`, {
    method: "POST",
    headers: { "X-Api-Key": key!, "Content-Type": "application/json" },
    body: JSON.stringify({ phone, code }),
  });
  return res.ok;
}
