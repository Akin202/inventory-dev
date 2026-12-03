import { describe, expect, it } from "vitest";
import { detectAccountProvider, parseEnvText, serializeEnvVars } from "@/lib/env-parser";

describe("env parser and serializer", () => {
  it("parses standard, quoted, export, inline-comment, and multiline entries", () => {
    const sample = [
      "# Database config",
      "export NEXT_PUBLIC_SUPABASE_URL=https://abc.supabase.co # public",
      'SUPABASE_SERVICE_ROLE_KEY="srv_123==abc"',
      "PAYSTACK_SECRET_KEY='sk_test_xyz'",
      'PRIVATE_KEY="line1\\nline2"',
      "EMPTY_VAR=",
    ].join("\n");

    const result = parseEnvText(sample);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.entries).toEqual([
      {
        key: "NEXT_PUBLIC_SUPABASE_URL",
        value: "https://abc.supabase.co",
        suggestedProvider: "supabase",
        isLikelySecret: false,
      },
      {
        key: "SUPABASE_SERVICE_ROLE_KEY",
        value: "srv_123==abc",
        suggestedProvider: "supabase",
        isLikelySecret: true,
      },
      {
        key: "PAYSTACK_SECRET_KEY",
        value: "sk_test_xyz",
        suggestedProvider: "paystack",
        isLikelySecret: true,
      },
      {
        key: "PRIVATE_KEY",
        value: "line1\nline2",
        suggestedProvider: null,
        isLikelySecret: true,
      },
      {
        key: "EMPTY_VAR",
        value: "",
        suggestedProvider: null,
        isLikelySecret: false,
      },
    ]);
  });

  it("reports duplicate keys and malformed lines cleanly", () => {
    const sample = [
      "RESEND_API_KEY=re_111",
      "RESEND_API_KEY=re_222",
      "NOT_VALID_LINE",
      "123BAD=oops",
    ].join("\n");

    const result = parseEnvText(sample);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]?.value).toBe("re_222");
    expect(result.warnings).toHaveLength(1);
    expect(result.errors).toHaveLength(2);
  });

  it("serializes values with spaces or newlines safely", () => {
    const out = serializeEnvVars([
      { key: "SIMPLE", value: "abc" },
      { key: "WITH_SPACE", value: "hello world" },
      { key: "MULTI", value: "a\nb" },
    ]);
    // Format verified against the real Next.js loader in env-roundtrip.test.ts.
    expect(out).toBe("SIMPLE=abc\nWITH_SPACE='hello world'\nMULTI=`a\nb`");
    expect(detectAccountProvider("ANTHROPIC_API_KEY")).toBe("anthropic");
  });
});
