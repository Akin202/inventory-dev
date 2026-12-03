import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppHttpError } from "@/lib/auth/rbac";

export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
} as const;

/**
 * A same-site path to send the user to, or `fallback`. Browsers read "\" as
 * "/", so "/\evil.com" would leave the site; control characters could split
 * headers. Both are refused.
 */
export function safeRedirectPath(raw: string | null, fallback = "/"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(raw)) {
    return fallback;
  }
  return raw;
}

export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof AppHttpError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status, headers: NO_STORE_HEADERS },
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500, headers: NO_STORE_HEADERS },
  );
}
