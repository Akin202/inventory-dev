import "server-only";
import crypto from "node:crypto";
import { parseMasterKey, unwrapDek, wrapDek, type WrappedDek } from "@/lib/crypto/envelope";
import { getServerEnv } from "@/lib/env";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const KEY_LENGTH = 32;
const CURRENT_KEY_VERSION = 1;

export type WrappedDekPayload = WrappedDek;

export interface EncryptedSecretPayload {
  encryptedValue: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

export function generateOrgDek(): Buffer {
  return crypto.randomBytes(KEY_LENGTH);
}

/** Wraps with the given key, else the current ENCRYPTION_MASTER_KEY. */
export function wrapOrgDek(dek: Buffer, orgId: string, masterKeyHex?: string): WrappedDekPayload {
  const masterKey = parseMasterKey(masterKeyHex ?? getServerEnv().ENCRYPTION_MASTER_KEY);
  return wrapDek(dek, orgId, masterKey, CURRENT_KEY_VERSION);
}

/**
 * Unwraps with the given key. With none, tries ENCRYPTION_MASTER_KEY and then,
 * only while a rotation is in progress, ENCRYPTION_MASTER_KEY_PREVIOUS.
 */
export function unwrapOrgDek(wrapped: WrappedDekPayload, orgId: string, masterKeyHex?: string): Buffer {
  if (masterKeyHex) {
    return unwrapDek(wrapped, orgId, parseMasterKey(masterKeyHex));
  }
  const env = getServerEnv();
  try {
    return unwrapDek(wrapped, orgId, parseMasterKey(env.ENCRYPTION_MASTER_KEY));
  } catch (err) {
    if (!env.ENCRYPTION_MASTER_KEY_PREVIOUS) throw err;
    return unwrapDek(wrapped, orgId, parseMasterKey(env.ENCRYPTION_MASTER_KEY_PREVIOUS));
  }
}

export function buildSecretAad(orgId: string, scope: string, recordId: string): string {
  return `${orgId}:${scope}:${recordId}`;
}

export function encryptSecret(
  plaintext: string,
  dek: Buffer,
  aad: string,
): EncryptedSecretPayload {
  if (dek.length !== KEY_LENGTH) {
    throw new Error("DEK must be 32 bytes");
  }
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, dek, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    encryptedValue: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    keyVersion: CURRENT_KEY_VERSION,
  };
}

export function decryptSecret(
  payload: EncryptedSecretPayload,
  dek: Buffer,
  aad: string,
): string {
  if (dek.length !== KEY_LENGTH) {
    throw new Error("DEK must be 32 bytes");
  }
  const iv = Buffer.from(payload.iv, "base64");
  const authTag = Buffer.from(payload.authTag, "base64");
  const ciphertext = Buffer.from(payload.encryptedValue, "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, dek, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function buildMaskedHint(value: string, isSecret = true): string {
  if (!isSecret) {
    return value.length > 48 ? `${value.slice(0, 45)}...` : value;
  }
  if (value.length === 0) {
    return "(empty)";
  }
  if (value.length <= 8) {
    return `•••• (${value.length} chars)`;
  }
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateInviteToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}
