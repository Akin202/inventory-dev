import type { AccountProvider } from "@/types/database";

export interface ParsedEnvEntry {
  key: string;
  value: string;
  suggestedProvider: AccountProvider | null;
  isLikelySecret: boolean;
}

export interface EnvParseResult {
  entries: ParsedEnvEntry[];
  warnings: string[];
  errors: string[];
}

const VALID_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const UNESCAPED_VAR_REF_RE = /(^|[^\\])\$(\{|[A-Za-z_])/;

const PROVIDER_PREFIXES: Array<{ pattern: RegExp; provider: AccountProvider }> = [
  { pattern: /^(NEXT_PUBLIC_)?SUPABASE_/, provider: "supabase" },
  { pattern: /^DATABASE_URL$|^DIRECT_URL$/, provider: "supabase" },
  { pattern: /^(NEXT_PUBLIC_)?PAYSTACK_/, provider: "paystack" },
  { pattern: /^RESEND_/, provider: "resend" },
  { pattern: /^VERCEL_/, provider: "vercel" },
  { pattern: /^GITHUB_/, provider: "github" },
  { pattern: /^OPENAI_/, provider: "openai" },
  { pattern: /^ANTHROPIC_/, provider: "anthropic" },
  { pattern: /^(GOOGLE_CLOUD_|GCP_)/, provider: "gcp" },
];

export function detectAccountProvider(key: string): AccountProvider | null {
  for (const rule of PROVIDER_PREFIXES) {
    if (rule.pattern.test(key)) return rule.provider;
  }
  return null;
}

export function isLikelySecretKey(key: string): boolean {
  if (key.startsWith("NEXT_PUBLIC_")) return false;
  return /(SECRET|KEY|TOKEN|PASSWORD|PASS|PRIVATE|DATABASE_URL|DIRECT_URL|AUTH|WEBHOOK)/i.test(key);
}

function stripInlineComment(raw: string): string {
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "#" && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw.trim();
}


export function parseEnvText(input: string): EnvParseResult {
  const normalized = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const entriesByKey = new Map<string, ParsedEnvEntry>();
  const warnings: string[] = [];
  const errors: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const lineBody = trimmed.startsWith("export ") ? trimmed.slice(7).trimStart() : trimmed;
    const eqIndex = lineBody.indexOf("=");
    if (eqIndex <= 0) {
      errors.push(`Line ${i + 1}: missing '=' assignment`);
      continue;
    }

    const key = lineBody.slice(0, eqIndex).trim();
    if (!VALID_KEY_RE.test(key)) {
      errors.push(`Line ${i + 1}: invalid variable name "${key}"`);
      continue;
    }

    const rawVal = lineBody.slice(eqIndex + 1).trimStart();
    const quote = rawVal[0];
    let rawContent: string;

    if (quote === '"' || quote === "'" || quote === "`") {
      let buffer = rawVal.slice(1);
      let endIdx = findClosingQuote(buffer, quote);
      while (endIdx === -1 && i + 1 < lines.length) {
        i += 1;
        buffer += `\n${lines[i]}`;
        endIdx = findClosingQuote(buffer, quote);
      }
      if (endIdx === -1) {
        errors.push(`Line ${i + 1}: unterminated ${quote} quote for ${key}`);
        continue;
      }
      rawContent = buffer.slice(0, endIdx);
    } else {
      rawContent = stripInlineComment(rawVal);
    }

    if (UNESCAPED_VAR_REF_RE.test(rawContent)) {
      warnings.push(
        `${key} references another variable with $; Next.js would expand it, but it is stored literally here`,
      );
    }
    // Same semantics as Next.js (@next/env): only double quotes expand \n and \r,
    // and \$ is a literal dollar in every style.
    const expanded = quote === '"' ? rawContent.replace(/\\n/g, "\n").replace(/\\r/g, "\r") : rawContent;
    const value = expanded.replace(/\\\$/g, "$");

    if (entriesByKey.has(key)) {
      warnings.push(`Duplicate key "${key}" on line ${i + 1}; kept latest value`);
    }

    entriesByKey.set(key, {
      key,
      value,
      suggestedProvider: detectAccountProvider(key),
      isLikelySecret: isLikelySecretKey(key),
    });
  }

  return {
    entries: Array.from(entriesByKey.values()),
    warnings,
    errors,
  };
}

function findClosingQuote(text: string, quoteChar: string): number {
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && quoteChar === '"') {
      escaped = true;
      continue;
    }
    if (ch === quoteChar) {
      return i;
    }
  }
  return -1;
}

/**
 * Quote one value so Next.js (@next/env) loads it back byte-for-byte.
 * Verified against the real loader: "$" must be written "\$" in every style;
 * single quotes and backticks keep everything else literal; double quotes
 * would mangle backslashes, so they are the last resort.
 */
function quoteEnvValue(key: string, value: string): string {
  const escaped = value.replace(/\$/g, "\\$");
  if (!/[\s#'"`\\]/.test(value)) return escaped;
  if (!value.includes("'") && !value.includes("\n")) return `'${escaped}'`;
  if (!value.includes("`")) return `\`${escaped}\``;
  if (!value.includes('"') && !value.includes("\\")) return `"${escaped}"`;
  throw new Error(
    `${key} contains ', " and \` together, so no .env quoting can hold it safely; store it another way`,
  );
}

export function serializeEnvVars(entries: Array<{ key: string; value: string }>): string {
  return entries.map(({ key, value }) => `${key}=${quoteEnvValue(key, value)}`).join("\n");
}
