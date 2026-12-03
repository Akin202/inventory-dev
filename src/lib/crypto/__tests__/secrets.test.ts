import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildMaskedHint,
  buildSecretAad,
  decryptSecret,
  encryptSecret,
  generateInviteToken,
  generateOrgDek,
  hashInviteToken,
  unwrapOrgDek,
  wrapOrgDek,
} from "@/lib/crypto/secrets";

const TEST_MASTER_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OTHER_MASTER_KEY = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

describe("secrets envelope encryption", () => {
  it("wraps and unwraps an org DEK with matching orgId", () => {
    const dek = generateOrgDek();
    const wrapped = wrapOrgDek(dek, "org-1", TEST_MASTER_KEY);
    const unwrapped = unwrapOrgDek(wrapped, "org-1", TEST_MASTER_KEY);

    expect(unwrapped.equals(dek)).toBe(true);
  });

  it("rejects DEK unwrap if orgId or master key differs", () => {
    const dek = generateOrgDek();
    const wrapped = wrapOrgDek(dek, "org-1", TEST_MASTER_KEY);

    expect(() => unwrapOrgDek(wrapped, "org-2", TEST_MASTER_KEY)).toThrow();
    expect(() => unwrapOrgDek(wrapped, "org-1", OTHER_MASTER_KEY)).toThrow();
  });

  it("encrypts and decrypts secrets and blocks AAD/ciphertext tampering", () => {
    const dek = generateOrgDek();
    const aad = buildSecretAad("org-1", "env_var", "var-123");
    const encrypted = encryptSecret("sk_live_super_secret_9876", dek, aad);

    expect(encrypted.encryptedValue).not.toContain("sk_live_super_secret");
    expect(decryptSecret(encrypted, dek, aad)).toBe("sk_live_super_secret_9876");

    // Wrong AAD (cross-record transplant attempt) must fail
    const wrongAad = buildSecretAad("org-1", "env_var", "var-999");
    expect(() => decryptSecret(encrypted, dek, wrongAad)).toThrow();

    // Tampered authTag must fail
    const tampered = {
      ...encrypted,
      authTag: Buffer.from("0000000000000000").toString("base64"),
    };
    expect(() => decryptSecret(tampered, dek, aad)).toThrow();
  });

  it("masks secrets without exposing middle characters", () => {
    expect(buildMaskedHint("sk_live_1234567890abcd")).toBe("sk_l••••abcd");
    expect(buildMaskedHint("short")).toBe("•••• (5 chars)");
    expect(buildMaskedHint("")).toBe("(empty)");
    expect(buildMaskedHint("https://flagiq.org", false)).toBe("https://flagiq.org");
  });

  it("hashes invite tokens deterministically and generates high-entropy tokens", () => {
    const t1 = generateInviteToken();
    const t2 = generateInviteToken();
    expect(t1).not.toBe(t2);
    expect(hashInviteToken(t1)).toBe(hashInviteToken(t1));
    expect(hashInviteToken(t1)).not.toBe(t1);
    expect(hashInviteToken(t1)).toHaveLength(64);
  });
});

describe("master key rotation window", () => {
  const baseEnv = {
    NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-123456",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-123456",
  };

  function stubEnv(vars: Record<string, string>) {
    for (const [k, v] of Object.entries({ ...baseEnv, ...vars })) vi.stubEnv(k, v);
  }

  afterEach(() => vi.unstubAllEnvs());

  it("still opens a DEK wrapped with the previous key while rotation is in progress", () => {
    const dek = generateOrgDek();
    const wrapped = wrapOrgDek(dek, "org-1", TEST_MASTER_KEY);
    stubEnv({ ENCRYPTION_MASTER_KEY: OTHER_MASTER_KEY, ENCRYPTION_MASTER_KEY_PREVIOUS: TEST_MASTER_KEY });

    expect(unwrapOrgDek(wrapped, "org-1").equals(dek)).toBe(true);
  });

  it("wraps new DEKs with the current key, not the previous one", () => {
    stubEnv({ ENCRYPTION_MASTER_KEY: OTHER_MASTER_KEY, ENCRYPTION_MASTER_KEY_PREVIOUS: TEST_MASTER_KEY });
    const wrapped = wrapOrgDek(generateOrgDek(), "org-1");

    expect(() => unwrapOrgDek(wrapped, "org-1", OTHER_MASTER_KEY)).not.toThrow();
    expect(() => unwrapOrgDek(wrapped, "org-1", TEST_MASTER_KEY)).toThrow();
  });

  it("fails closed once the previous key is removed", () => {
    const wrapped = wrapOrgDek(generateOrgDek(), "org-1", TEST_MASTER_KEY);
    stubEnv({ ENCRYPTION_MASTER_KEY: OTHER_MASTER_KEY });

    expect(() => unwrapOrgDek(wrapped, "org-1")).toThrow();
  });
});
