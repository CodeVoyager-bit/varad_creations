/** The same-site path to return to after sign-in; anything a browser could read as another site is dropped. */
export function safeNext(n: string | null) {
  if (!n?.startsWith("/")) return null;
  // parse like the browser will: "/\evil.com" and "/<tab>/evil.com" both mean another host
  const u = new URL(n, "http://same.invalid");
  return u.origin === "http://same.invalid" && !u.pathname.startsWith("//") ? u.pathname + u.search + u.hash : null;
}
