import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseMasterKey, unwrapDek, wrapDek } from "@/lib/crypto/envelope";
import { createRecordingClient, filterValue, ok } from "@/test/supabase-mock";
import {
  applyRotation,
  createSupabaseRotationStore,
  planRotation,
  readRotationKeys,
  type OrgKeyRow,
  type RotationStore,
} from "../rotation";

const OLD_HEX = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const NEW_HEX = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const STRANGER_HEX = "aa".repeat(32);
const OLD = parseMasterKey(OLD_HEX);
const NEW = parseMasterKey(NEW_HEX);

function orgRow(id: string, masterKey: Buffer, dek = crypto.randomBytes(32)): { row: OrgKeyRow; dek: Buffer } {
  const w = wrapDek(dek, id, masterKey, 1);
  return {
    dek,
    row: { id, encrypted_dek: w.encryptedDek, dek_iv: w.iv, dek_tag: w.authTag, key_version: w.keyVersion },
  };
}

describe("readRotationKeys", () => {
  it("reads the old key from ENCRYPTION_MASTER_KEY_PREVIOUS and the new one from ENCRYPTION_MASTER_KEY", () => {
    const keys = readRotationKeys({ ENCRYPTION_MASTER_KEY_PREVIOUS: OLD_HEX, ENCRYPTION_MASTER_KEY: NEW_HEX });
    expect(keys.oldKey.equals(OLD)).toBe(true);
    expect(keys.newKey.equals(NEW)).toBe(true);
  });

  it("refuses a missing, malformed or unchanged key", () => {
    expect(() => readRotationKeys({ ENCRYPTION_MASTER_KEY: NEW_HEX })).toThrow(/PREVIOUS/);
    expect(() => readRotationKeys({ ENCRYPTION_MASTER_KEY_PREVIOUS: OLD_HEX, ENCRYPTION_MASTER_KEY: "abc" })).toThrow(
      /ENCRYPTION_MASTER_KEY/,
    );
    expect(() =>
      readRotationKeys({ ENCRYPTION_MASTER_KEY_PREVIOUS: OLD_HEX, ENCRYPTION_MASTER_KEY: OLD_HEX }),
    ).toThrow(/same/);
  });
});

describe("planRotation", () => {
  it("re-wraps the same DEK under the new key and nothing else can open it", () => {
    const { row, dek } = orgRow("org-a", OLD);
    const [plan] = planRotation([row], OLD, NEW);

    expect(plan?.status).toBe("rotate");
    if (plan?.status !== "rotate") throw new Error("expected rotate");
    expect(unwrapDek(plan.to, "org-a", NEW).equals(dek)).toBe(true);
    expect(() => unwrapDek(plan.to, "org-a", OLD)).toThrow();
    expect(plan.to.keyVersion).toBe(1);
    expect(plan.from.encryptedDek).toBe(row.encrypted_dek);
  });

  it("skips orgs already under the new key and flags ones neither key opens", () => {
    const done = orgRow("org-done", NEW).row;
    const lost = orgRow("org-lost", parseMasterKey(STRANGER_HEX)).row;

    expect(planRotation([done, lost], OLD, NEW).map((p) => [p.orgId, p.status])).toEqual([
      ["org-done", "already_rotated"],
      ["org-lost", "unreadable"],
    ]);
  });
});

describe("applyRotation", () => {
  it("swaps each planned org, audits only real swaps, and reports conflicts", async () => {
    const plans = planRotation(
      [orgRow("org-a", OLD).row, orgRow("org-b", OLD).row, orgRow("org-c", NEW).row],
      OLD,
      NEW,
    );
    const audited: string[] = [];
    const store: RotationStore = {
      swapWrappedDek: async (orgId) => orgId !== "org-b",
      recordAudit: async (orgId) => {
        audited.push(orgId);
      },
    };

    const result = await applyRotation(plans, store);

    expect(result).toEqual({ rotated: ["org-a"], conflicts: ["org-b"], alreadyRotated: ["org-c"], unreadable: [] });
    expect(audited).toEqual(["org-a"]);
  });
});

describe("createSupabaseRotationStore", () => {
  it("only overwrites the row if it still holds the old wrap", async () => {
    const [plan] = planRotation([orgRow("org-a", OLD).row], OLD, NEW);
    if (plan?.status !== "rotate") throw new Error("expected rotate");
    const { client, ops } = createRecordingClient(() => ok({ id: "org-a" }));

    const swapped = await createSupabaseRotationStore(client).swapWrappedDek("org-a", plan.from, plan.to);

    expect(swapped).toBe(true);
    const update = ops.find((o) => o.kind === "update");
    expect(update?.table).toBe("organizations");
    expect(update?.payload).toEqual({ encrypted_dek: plan.to.encryptedDek, dek_iv: plan.to.iv, dek_tag: plan.to.authTag });
    expect(filterValue(update!, "id")).toBe("org-a");
    expect(filterValue(update!, "encrypted_dek")).toBe(plan.from.encryptedDek);
  });

  it("reports a lost race as no swap", async () => {
    const [plan] = planRotation([orgRow("org-a", OLD).row], OLD, NEW);
    if (plan?.status !== "rotate") throw new Error("expected rotate");
    const { client } = createRecordingClient(() => ok(null));

    expect(await createSupabaseRotationStore(client).swapWrappedDek("org-a", plan.from, plan.to)).toBe(false);
  });

  it("writes a system audit row with no key material", async () => {
    const { client, ops } = createRecordingClient(() => ok());

    await createSupabaseRotationStore(client).recordAudit("org-a");

    const insert = ops.find((o) => o.kind === "insert");
    expect(insert?.table).toBe("audit_logs");
    expect(insert?.payload).toMatchObject({
      org_id: "org-a",
      actor_user_id: null,
      action: "org.master_key_rotate",
      target_type: "organization",
      target_id: "org-a",
    });
    expect(JSON.stringify(insert?.payload)).not.toMatch(new RegExp(`${OLD_HEX}|${NEW_HEX}`));
  });
});
