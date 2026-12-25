import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic redirect only (no database call): sends signed-out visitors to sign-in before
 * private pages render. Real authorization happens server-side in every page and action.
 */
export function proxy(req: NextRequest) {
  const at = req.nextUrl.pathname + req.nextUrl.search;
  if (getSessionCookie(req)) {
    // a sign-in that has run out is only noticed on the page: this tells it where to come back to
    const headers = new Headers(req.headers);
    headers.set("x-at", at);
    return NextResponse.next({ request: { headers } });
  }
  const url = new URL("/login", req.url);
  url.searchParams.set("next", at);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/admin/:path*", "/account/:path*", "/orders/:path*", "/checkout", "/delivery", "/delivery/((?!join|ended).*)"],
};
