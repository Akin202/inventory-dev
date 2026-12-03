import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { afterEach, describe, expect, it } from "vitest";
import { parseEnvText, serializeEnvVars } from "@/lib/env-parser";

// Real-world nasties: every one of these is a value a developer could store.
const TRICKY: Array<{ key: string; value: string }> = [
  { key: "PLAIN", value: "sk_live_abc123" },
  { key: "DOLLAR_PASSWORD", value: "pa$$w0rd$HOME" },
  { key: "DOLLAR_BRACE", value: "x${PATH}y" },
  { key: "SPACES", value: "hello world" },
  { key: "LEADING_SPACE", value: "  padded  " },
  { key: "HASH", value: "abc#not-a-comment" },
  { key: "DOUBLE_QUOTES", value: 'say "hi"' },
  { key: "SINGLE_QUOTE", value: "it's" },
  { key: "BOTH_QUOTES", value: `it's "quoted"` },
  { key: "BACKSLASH", value: "C:\\path\\to" },
  { key: "LITERAL_BACKSLASH_N", value: "a\\nb" },
  { key: "MULTILINE_KEY", value: "-----BEGIN KEY-----\nabc$def\n-----END KEY-----" },
  { key: "JSON", value: '{"a":1,"b":"x y"}' },
  { key: "URL", value: "postgres://u:p@h:5432/db?sslmode=require&x=$y" },
  { key: "EMPTY", value: "" },
];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  for (const { key } of TRICKY) delete process.env[key];
});

describe("exported .env files", () => {
  it("load back in Next.js with every value byte-for-byte intact", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "inventory-env-"));
    dirs.push(dir);
    writeFileSync(path.join(dir, ".env"), serializeEnvVars(TRICKY));
    for (const { key } of TRICKY) delete process.env[key];

    loadEnvConfig(dir, true, { info: () => undefined, error: () => undefined }, true);

    for (const { key, value } of TRICKY) {
      expect({ key, value: process.env[key] ?? "" }).toEqual({ key, value });
    }
  });

  it("re-import through our own parser to the same values", () => {
    const parsed = parseEnvText(serializeEnvVars(TRICKY));

    expect(parsed.errors).toEqual([]);
    expect(parsed.entries.map((e) => ({ key: e.key, value: e.value }))).toEqual(TRICKY);
  });

  it("refuses a value no .env quoting can hold instead of corrupting it", () => {
    expect(() => serializeEnvVars([{ key: "IMPOSSIBLE", value: "a'b\"c`d" }])).toThrow(/IMPOSSIBLE/);
  });
});

describe("importing hand-written .env files", () => {
  it("treats \\$ as a literal dollar, like Next.js does", () => {
    const parsed = parseEnvText('A=pa\\$word\nB="x\\$y"\nC=`z\\$w`');

    expect(parsed.entries.map((e) => e.value)).toEqual(["pa$word", "x$y", "z$w"]);
  });

  it("warns when a value references $VARS that Next.js would expand", () => {
    const parsed = parseEnvText("DATABASE_URL=postgres://$DB_USER@host");

    expect(parsed.entries[0]?.value).toBe("postgres://$DB_USER@host");
    expect(parsed.warnings.join(" ")).toMatch(/DATABASE_URL/);
  });
});
