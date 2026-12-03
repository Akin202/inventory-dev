import { z } from "zod";
import { ACCOUNT_PROVIDERS } from "@/lib/providers";

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers, and hyphens only");

const optionalUrlSchema = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .refine((v) => v === null || /^https?:\/\/.+/.test(v), "Must be a valid http(s) URL");

const optionalTextSchema = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullable();

export const projectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  description: optionalTextSchema.optional(),
  status: z.enum(["active", "paused", "archived"]).default("active"),
  clientName: optionalTextSchema.optional(),
  repoUrl: optionalUrlSchema.optional(),
  githubIdentity: optionalTextSchema.optional(),
  prodUrl: optionalUrlSchema.optional(),
  stagingUrl: optionalUrlSchema.optional(),
});

export const accountSchema = z.object({
  provider: z.enum(ACCOUNT_PROVIDERS),
  label: z.string().trim().min(2).max(120),
  accountIdentifier: z.string().trim().min(2).max(160),
  externalId: optionalTextSchema.optional(),
  dashboardUrl: optionalUrlSchema.optional(),
  ownerUserId: z.string().uuid().nullable().optional(),
  credentialsSecret: z.string().optional(),
  notes: optionalTextSchema.optional(),
});

export const accountUpdateSchema = accountSchema
  .omit({ credentialsSecret: true })
  .extend({
    // keep: leave the stored login as is; replace: re-encrypt a new one; clear: delete it.
    credentialsMode: z.enum(["keep", "replace", "clear"]).default("keep"),
    credentialsSecret: z.string().optional(),
  })
  .refine(
    (v) => v.credentialsMode !== "replace" || (v.credentialsSecret ?? "").trim() !== "",
    { message: "Enter the new login to store", path: ["credentialsSecret"] },
  );

export const projectAccountLinkSchema = z.object({
  projectId: z.string().uuid(),
  accountId: z.string().uuid(),
  roleLabel: z.string().trim().min(1).max(80),
  externalResourceId: optionalTextSchema.optional(),
  externalResourceUrl: optionalUrlSchema.optional(),
  notes: optionalTextSchema.optional(),
});

export const subscriptionSchema = z.object({
  accountId: z.string().uuid().nullable().optional(),
  vendorName: z.string().trim().min(2).max(120),
  planName: z.string().trim().min(1).max(120),
  billingCycle: z.enum(["monthly", "yearly", "one_time", "usage"]),
  amountMajor: z.string().trim().min(1),
  currency: z.enum(["NGN", "USD", "GBP", "EUR"]),
  renewalDate: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  autoRenew: z.boolean().default(true),
  ownerUserId: z.string().uuid().nullable().optional(),
  status: z.enum(["active", "canceling", "canceled"]).default("active"),
  notes: optionalTextSchema.optional(),
  projectIds: z.array(z.string().uuid()).default([]),
});

export const projectSubscriptionLinkSchema = z.object({
  projectId: z.string().uuid(),
  subscriptionId: z.string().uuid(),
});

export const envVarUpsertSchema = z.object({
  projectId: z.string().uuid(),
  environment: z.enum(["local", "preview", "production"]),
  key: z
    .string()
    .trim()
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Env key must be valid uppercase/alphanumeric identifier"),
  value: z.string(),
  isSecret: z.boolean().default(true),
  linkedAccountId: z.string().uuid().nullable().optional(),
});

export const envVarDeleteSchema = z.object({
  projectId: z.string().uuid(),
  envVarId: z.string().uuid(),
});

export const envBulkImportSchema = z.object({
  projectId: z.string().uuid(),
  environment: z.enum(["local", "preview", "production"]),
  rawEnvText: z.string().min(1, "Paste at least one environment variable"),
  overwriteExisting: z.boolean().default(true),
});

export const uuidSchema = z.string().uuid("Invalid id");

export const memberRoleUpdateSchema = z.object({
  memberId: z.string().uuid(),
  role: z.enum(["admin", "developer"]),
});

export const inviteCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["admin", "developer"]).default("developer"),
});

export const projectMembershipSchema = z.object({
  projectId: z.string().uuid(),
  userId: z.string().uuid(),
  canRevealSecrets: z.boolean().default(true),
});

export const connectorCreateSchema = z.object({
  provider: z.enum(["supabase", "vercel"]),
  label: z.string().trim().min(2).max(120),
  token: z.string().trim().min(8, "Access token is required"),
  teamId: optionalTextSchema.optional(),
});

export const revealSecretRequestSchema = z.discriminatedUnion("targetType", [
  z.object({
    targetType: z.literal("env_var"),
    id: z.string().uuid(),
  }),
  z.object({
    targetType: z.literal("account_credentials"),
    id: z.string().uuid(),
  }),
]);
