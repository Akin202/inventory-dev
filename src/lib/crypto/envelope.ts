/**
 * Org DEK wrapping (AES-256-GCM under the master key).
 *
 * Deliberately free of `server-only`, env access and path aliases so the
 * master-key rotation script can import it under plain `node`. App code
 * should go through `@/lib/crypto/secrets`, which reads the key from env.
 */
import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
export const DEK_LENGTH = 32;

export interface WrappedDek {
  encryptedDek: string;
  iv: string;
  authTag: string;
  keyVersion: number;
}

export function parseMasterKey(hex: string | undefined, name = "Master encryption key"): Buffer {
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`${name} must be a 64-character hex string`);
  }
  return Buffer.from(hex, "hex");
}

function dekAad(orgId: string, keyVersion: number): Buffer {
  return Buffer.from(`org:${orgId}:dek:v${keyVersion}`, "utf8");
}

export function wrapDek(dek: Buffer, orgId: string, masterKey: Buffer, keyVersion: number): WrappedDek {
  if (dek.length !== DEK_LENGTH) {
    throw new Error("Data encryption key must be 32 bytes");
  }
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, masterKey, iv);
  cipher.setAAD(dekAad(orgId, keyVersion));
  const encrypted = Buffer.concat([cipher.update(dek), cipher.final()]);

  return {
    encryptedDek: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion,
  };
}

export function unwrapDek(wrapped: WrappedDek, orgId: string, masterKey: Buffer): Buffer {
  const decipher = crypto.createDecipheriv(ALGORITHM, masterKey, Buffer.from(wrapped.iv, "base64"));
  decipher.setAAD(dekAad(orgId, wrapped.keyVersion));
  decipher.setAuthTag(Buffer.from(wrapped.authTag, "base64"));

  const dek = Buffer.concat([decipher.update(Buffer.from(wrapped.encryptedDek, "base64")), decipher.final()]);
  if (dek.length !== DEK_LENGTH) {
    throw new Error("Unwrapped DEK has invalid length");
  }
  return dek;
}
