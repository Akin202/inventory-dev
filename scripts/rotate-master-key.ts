/**
 * Rotate ENCRYPTION_MASTER_KEY without downtime. Full runbook: docs/master-key-rotation.md
 *
 *   node --env-file=.env.rotation scripts/rotate-master-key.ts           # dry run
 *   node --env-file=.env.rotation scripts/rotate-master-key.ts --apply   # write
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 * ENCRYPTION_MASTER_KEY (new) and ENCRYPTION_MASTER_KEY_PREVIOUS (old).
 * Prints org ids and counts only; never key material.
 */
import { createClient } from "@supabase/supabase-js";
import {
  applyRotation,
  createSupabaseRotationStore,
  planRotation,
  readRotationKeys,
  type OrgKeyRow,
} from "./rotate-master-key/rotation.ts";

async function main(): Promise<number> {
  const shouldApply = process.argv.includes("--apply");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }
  const { oldKey, newKey } = readRotationKeys(process.env);
  const client = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data, error } = await client
    .from("organizations")
    .select("id, encrypted_dek, dek_iv, dek_tag, key_version");
  if (error) throw new Error(`Could not read organizations: ${error.message}`);

  const plans = planRotation((data ?? []) as OrgKeyRow[], oldKey, newKey);
  const count = (status: string) => plans.filter((p) => p.status === status).length;
  console.info(
    `Orgs: ${plans.length} · to rotate: ${count("rotate")} · already on new key: ${count("already_rotated")} · unreadable: ${count("unreadable")}`,
  );

  const unreadable = plans.filter((p) => p.status === "unreadable").map((p) => p.orgId);
  if (unreadable.length > 0) {
    console.error(`Neither key opens these orgs, so nothing was written: ${unreadable.join(", ")}`);
    return 1;
  }
  if (!shouldApply) {
    console.info("Dry run. Re-run with --apply to write.");
    return 0;
  }

  const result = await applyRotation(plans, createSupabaseRotationStore(client));
  console.info(`Rotated: ${result.rotated.length} · changed by someone else mid-run: ${result.conflicts.length}`);
  if (result.conflicts.length > 0) {
    console.error(`Re-run to pick up: ${result.conflicts.join(", ")}`);
    return 1;
  }
  console.info("Done. Remove ENCRYPTION_MASTER_KEY_PREVIOUS from the deployment and redeploy.");
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
