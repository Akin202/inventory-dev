import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv } from "@/lib/env";
import { buildContentSecurityPolicy, generateNonce } from "@/lib/security/csp";

interface PendingCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

/**
 * Runs before every page and API request and does two jobs:
 *
 * 1. Refreshes the Supabase auth session and writes the rotated cookies back.
 *    Server Components cannot set cookies, so without this an expired access
 *    token is never refreshed and every guard starts returning 401 about an
 *    hour after sign-in.
 * 2. Issues a per-request CSP nonce (Next.js stamps it on its inline scripts).
 *
 * This is session upkeep only: authorization stays in requireOrgAdmin /
 * requireProjectAccess on the server.
 */
export async function proxy(request: NextRequest) {
  const env = getPublicEnv();
  const pendingCookies: PendingCookie[] = [];
  const pendingHeaders: Record<string, string> = {};

  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          // Make the refreshed session visible to this request's server code...
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          // ...and remember it for the response going back to the browser.
          pendingCookies.push(...cookiesToSet);
          Object.assign(pendingHeaders, headers ?? {});
        },
      },
    },
  );

  // Validates the token and triggers a refresh when it has expired.
  await supabase.auth.getUser();

  const nonce = generateNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    isDev: process.env.NODE_ENV === "development",
  });

  // request.headers already carries any refreshed cookies set above.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  pendingCookies.forEach(({ name, value, options }) =>
    response.cookies.set(name, value, options),
  );
  Object.entries(pendingHeaders).forEach(([key, value]) => response.headers.set(key, value));

  return response;
}

export const config = {
  matcher: [
    // Skip static assets and image optimisation; run on pages and API routes.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
