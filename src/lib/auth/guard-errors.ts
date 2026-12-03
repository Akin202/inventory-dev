import { AppHttpError } from "@/lib/auth/rbac";

/**
 * True only when a guard failed because there is no valid session.
 * Anything else (bad config, database down) must surface as an error:
 * redirecting a signed-in user to /login makes /login bounce them back,
 * which loops forever (ERR_TOO_MANY_REDIRECTS).
 */
export function isSignedOutError(err: unknown): boolean {
  return err instanceof AppHttpError && err.status === 401;
}

/** True when the user is signed in but belongs to no organization yet. */
export function isNoOrgError(err: unknown): boolean {
  return err instanceof AppHttpError && err.status === 403;
}
