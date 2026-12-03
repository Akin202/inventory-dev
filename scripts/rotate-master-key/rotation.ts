/**
 * Master-key rotation: re-wrap every org's DEK under a new master key.
 * Secrets are never decrypted or re-encrypted; only the 32-byte DEK wrap changes.
 * Imports stay relative with explicit extensions so plain `node` can run this.
 */
import { parseMasterKey, unwrapDek, wrapDek, type WrappedDek } from "../../src/lib/crypto/envelope.ts";

export interface OrgKeyRow {
  id: string;
  encrypted_dek: string;
  dek_iv: string;
  dek_tag: string;
  key_version: number;
}

export type RotationPlan =
  | { orgId: string; status: "rotate"; from: WrappedDek; to: WrappedDek }
  | { orgId: string; status: "already_rotated" }
  | { orgId: string; status: "unreadable" };

export interface RotationResult {
  rotated: string[];
  conflicts: string[];
  alreadyRotated: string[];
  unreadable: string[];
}

export interface RotationStore {
  /** Overwrites the wrap only if the row still holds `from`. Returns whether it did. */
  swapWrappedDek(orgId: string, from: WrappedDek, to: WrappedDek): Promise<boolean>;
  recordAudit(orgId: string): Promise<void>;
}

export interface RotationKeys {
  oldKey: Buffer;
  newKey: Buffer;
}

export function readRotationKeys(env: Record<string, string | undefined>): RotationKeys {
  const oldKey = parseMasterKey(env.ENCRYPTION_MASTER_KEY_PREVIOUS, "ENCRYPTION_MASTER_KEY_PREVIOUS (the old key)");
  const newKey = parseMasterKey(env.ENCRYPTION_MASTER_KEY, "ENCRYPTION_MASTER_KEY (the new key)");
  if (oldKey.equals(newKey)) {
    throw new Error("ENCRYPTION_MASTER_KEY and ENCRYPTION_MASTER_KEY_PREVIOUS are the same key; nothing to rotate");
  }
  return { oldKey, newKey };
}

function toWrapped(row: OrgKeyRow): WrappedDek {
  return { encryptedDek: row.encrypted_dek, iv: row.dek_iv, authTag: row.dek_tag, keyVersion: row.key_version };
}

function tryUnwrap(wrapped: WrappedDek, orgId: string, key: Buffer): Buffer | null {
  try {
    return unwrapDek(wrapped, orgId, key);
  } catch {
    return null;
  }
}

export function planRotation(rows: OrgKeyRow[], oldKey: Buffer, newKey: Buffer): RotationPlan[] {
  return rows.map((row): RotationPlan => {
    const from = toWrapped(row);
    if (tryUnwrap(from, row.id, newKey)) {
      return { orgId: row.id, status: "already_rotated" };
    }
    const dek = tryUnwrap(from, row.id, oldKey);
    if (!dek) {
      return { orgId: row.id, status: "unreadable" };
    }
    const to = wrapDek(dek, row.id, newKey, row.key_version);
    // Belt and braces: never write a wrap we cannot open again.
    if (!unwrapDek(to, row.id, newKey).equals(dek)) {
      throw new Error(`Re-wrap self-check failed for org ${row.id}`);
    }
    return { orgId: row.id, status: "rotate", from, to };
  });
}

export async function applyRotation(plans: RotationPlan[], store: RotationStore): Promise<RotationResult> {
  const result: RotationResult = { rotated: [], conflicts: [], alreadyRotated: [], unreadable: [] };
  for (const plan of plans) {
    if (plan.status === "already_rotated") {
      result.alreadyRotated.push(plan.orgId);
    } else if (plan.status === "unreadable") {
      result.unreadable.push(plan.orgId);
    } else if (await store.swapWrappedDek(plan.orgId, plan.from, plan.to)) {
      await store.recordAudit(plan.orgId);
      result.rotated.push(plan.orgId);
    } else {
      result.conflicts.push(plan.orgId);
    }
  }
  return result;
}

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

interface UpdateChain {
  eq(column: string, value: string): UpdateChain;
  select(columns: string): { maybeSingle(): PromiseLike<QueryResult> };
}

interface TableChain {
  update(payload: Record<string, string>): UpdateChain;
  insert(payload: Record<string, unknown>): PromiseLike<QueryResult>;
}

/** Accepts the service-role supabase-js client (or a test double). */
export function createSupabaseRotationStore(client: { from(table: string): unknown }): RotationStore {
  const table = (name: string) => client.from(name) as TableChain;

  return {
    async swapWrappedDek(orgId, from, to) {
      const { data, error } = await table("organizations")
        .update({ encrypted_dek: to.encryptedDek, dek_iv: to.iv, dek_tag: to.authTag })
        .eq("id", orgId)
        .eq("encrypted_dek", from.encryptedDek)
        .select("id")
        .maybeSingle();
      if (error) throw new Error(`Could not update org ${orgId}: ${error.message}`);
      return data !== null;
    },
    async recordAudit(orgId) {
      const { error } = await table("audit_logs").insert({
        org_id: orgId,
        actor_user_id: null,
        action: "org.master_key_rotate",
        target_type: "organization",
        target_id: orgId,
        metadata: { via: "scripts/rotate-master-key.ts" },
      });
      if (error) throw new Error(`Org ${orgId} rotated, but the audit row failed: ${error.message}`);
    },
  };
}
