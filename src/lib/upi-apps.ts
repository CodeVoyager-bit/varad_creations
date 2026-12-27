/**
 * Opening a UPI app from the website. A website can't see which apps are installed, so:
 * - Android: the plain upi:// link. Android itself then lists the UPI apps on that phone, and only those.
 *   (Naming one app in the link sends people who don't have it to the Play Store or back to this page.)
 * - iPhone: there is no such list, so each app has its own link, and the page says so when nothing opens.
 */
export const IPHONE_UPI_APPS = [
  { id: "gpay", name: "Google Pay", mark: "G", open: "gpay://upi/pay" },
  { id: "phonepe", name: "PhonePe", mark: "Pe", open: "phonepe://pay" },
  { id: "paytm", name: "Paytm", mark: "P", open: "paytmmp://pay" },
] as const;

/** `link` is the standard upi://pay?… link; every app takes the same details after the "?". */
export const iphoneAppHref = (app: (typeof IPHONE_UPI_APPS)[number], link: string) => app.open + link.slice(link.indexOf("?"));
