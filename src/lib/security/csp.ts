export interface CspInput {
  nonce: string;
  supabaseUrl: string;
  isDev: boolean;
}

/** A fresh, unguessable value for each request (per the Next.js CSP guide). */
export function generateNonce(): string {
  return Buffer.from(crypto.randomUUID()).toString("base64");
}

/**
 * Nonce-based CSP: inline scripts and styles run only when Next.js stamps them
 * with this request's nonce. `unsafe-eval` is dev-only (React debug stacks).
 * The browser may talk to this app and the Supabase project, nothing else.
 */
export function buildContentSecurityPolicy({ nonce, supabaseUrl, isDev }: CspInput): string {
  const supabaseOrigin = new URL(supabaseUrl).origin;
  const supabaseRealtime = supabaseOrigin.replace(/^http/, "ws");

  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Dev only: the Next.js dev-tools badge injects un-nonced styles, and
    // browsers ignore 'unsafe-inline' whenever a nonce is listed. Production
    // has no dev tools, so it stays nonce-only.
    isDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' ${supabaseOrigin} ${supabaseRealtime}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (!isDev) {
    directives.push("upgrade-insecure-requests");
  }
  return directives.join("; ");
}
