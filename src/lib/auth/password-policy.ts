export const MIN_PASSWORD_LENGTH = 12;
/** Supabase hashes with bcrypt, which ignores everything past 72 bytes. */
const MAX_PASSWORD_BYTES = 72;

/** Returns a user-facing error, or null when the new password is acceptable. */
export function validateNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return `Keep it under ${MAX_PASSWORD_BYTES} bytes (about 72 plain characters).`;
  }
  if (password !== confirm) {
    return "The two passwords do not match.";
  }
  return null;
}
