/**
 * Opening a chosen UPI app from the website. A website can't see which apps are installed, so:
 * - Android: an intent link names the app, and Chrome goes to `missingUrl` when it isn't there. "Other app" is
 *   the plain upi:// link, for which Android itself lists the installed apps.
 * - iPhone: there is no such list, so each app has its own link, and other apps scan the QR code.
 */
export const UPI_APPS = [
  { id: "gpay", name: "Google Pay", mark: "G", pkg: "com.google.android.apps.nbu.paisa.user", ios: "gpay://upi/pay" },
  { id: "phonepe", name: "PhonePe", mark: "Pe", pkg: "com.phonepe.app", ios: "phonepe://pay" },
  { id: "paytm", name: "Paytm", mark: "P", pkg: "net.one97.paytm", ios: "paytmmp://pay" },
] as const;
export type UpiApp = (typeof UPI_APPS)[number];
export type Phone = "android" | "ios";

/** `link` is the standard upi://pay?… link; every app takes the same details after the "?". */
export function upiAppHref(app: UpiApp, phone: Phone, link: string, missingUrl: string) {
  const details = link.slice(link.indexOf("?"));
  return phone === "ios" ? app.ios + details : `intent://pay${details}#Intent;scheme=upi;package=${app.pkg};S.browser_fallback_url=${encodeURIComponent(missingUrl)};end`;
}
