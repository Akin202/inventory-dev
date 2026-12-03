import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH, validateNewPassword } from "@/lib/auth/password-policy";

describe("validateNewPassword", () => {
  const good = "correct-horse-battery";

  it("accepts a long enough password that matches its confirmation", () => {
    expect(validateNewPassword(good, good)).toBeNull();
  });

  it("rejects a password shorter than the minimum", () => {
    const short = "a".repeat(MIN_PASSWORD_LENGTH - 1);
    expect(validateNewPassword(short, short)).toMatch(/at least 12/);
  });

  it("rejects a password over 72 bytes (bcrypt silently truncates beyond that)", () => {
    const long = "a".repeat(73);
    expect(validateNewPassword(long, long)).toMatch(/72/);
  });

  it("counts multi-byte characters by bytes, not length", () => {
    const emoji = "😀".repeat(19); // 19 chars, 76 bytes
    expect(validateNewPassword(emoji, emoji)).toMatch(/72/);
  });

  it("rejects a confirmation that does not match", () => {
    expect(validateNewPassword(good, `${good}x`)).toMatch(/do not match/);
  });
});
