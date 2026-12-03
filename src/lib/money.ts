import type { BillingCycle } from "@/types/database";

const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: "₦",
  USD: "$",
  GBP: "£",
  EUR: "€",
};

export function formatMinorAmount(amountMinor: number, currency: string): string {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new Error("amountMinor must be a non-negative integer");
  }
  const code = currency.toUpperCase();
  const major = amountMinor / 100;
  const formatted = new Intl.NumberFormat("en-NG", {
    minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);

  const symbol = CURRENCY_SYMBOLS[code];
  return symbol ? `${symbol}${formatted}` : `${code} ${formatted}`;
}

export function parseMajorToMinor(input: string): number {
  const cleaned = input.replace(/[,_\s]/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Invalid currency amount. Use a non-negative number with up to 2 decimals.");
  }
  const [wholePart, decimalPart = ""] = cleaned.split(".");
  const paddedDecimals = decimalPart.padEnd(2, "0");
  const minor = Number(wholePart) * 100 + Number(paddedDecimals);
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new Error("Amount is out of safe integer range");
  }
  return minor;
}

export function monthlyEquivalentMinor(amountMinor: number, cycle: BillingCycle): number {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new Error("amountMinor must be a non-negative integer");
  }
  if (cycle === "monthly") return amountMinor;
  if (cycle === "yearly") return Math.round(amountMinor / 12);
  return 0;
}

export function sumMonthlyBurnByCurrency(
  items: Array<{ amount_minor: number; currency: string; billing_cycle: BillingCycle; status: string }>,
): Record<string, number> {
  return items.reduce<Record<string, number>>((acc, item) => {
    if (item.status === "canceled") return acc;
    const code = item.currency.toUpperCase();
    const monthly = monthlyEquivalentMinor(item.amount_minor, item.billing_cycle);
    return {
      ...acc,
      [code]: (acc[code] ?? 0) + monthly,
    };
  }, {});
}

/** Minor units back to a plain editable string ("20.50", "25000"), integer math only. */
export function minorToMajorInput(amountMinor: number): string {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new Error("amountMinor must be a non-negative integer");
  }
  const whole = Math.floor(amountMinor / 100);
  const cents = amountMinor % 100;
  return cents === 0 ? String(whole) : `${whole}.${String(cents).padStart(2, "0")}`;
}
