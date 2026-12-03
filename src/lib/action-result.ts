import { ZodError } from "zod";
import { AppHttpError } from "@/lib/auth/rbac";

export type ActionResult<T = undefined> =
  | { ok: true; data?: T }
  | { ok: false; error: string };

export function toActionError(err: unknown): { ok: false; error: string } {
  if (err instanceof AppHttpError) {
    return { ok: false, error: err.message };
  }
  if (err instanceof ZodError) {
    return {
      ok: false,
      error: err.issues[0]?.message ?? "Invalid input",
    };
  }
  if (err instanceof Error) {
    return { ok: false, error: err.message };
  }
  return { ok: false, error: "Unexpected error" };
}
