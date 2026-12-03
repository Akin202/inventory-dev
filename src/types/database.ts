export type OrgRole = "admin" | "developer";
export type ProjectStatus = "active" | "paused" | "archived";
export type AccountProvider =
  | "supabase"
  | "github"
  | "vercel"
  | "paystack"
  | "resend"
  | "domain"
  | "gcp"
  | "openai"
  | "anthropic"
  | "gmail"
  | "other";
export type BillingCycle = "monthly" | "yearly" | "one_time" | "usage";
export type SubscriptionStatus = "active" | "canceling" | "canceled";
export type EnvName = "local" | "preview" | "production";
export type VarSource = "manual" | "env_import" | "supabase_sync" | "vercel_sync";
export type SyncProvider = "supabase" | "vercel";

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  key_version: number;
  created_at: string;
}

export interface ProfileRecord {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  created_at: string;
}

export interface OrgMembershipRecord {
  id: string;
  org_id: string;
  user_id: string;
  role: OrgRole;
  created_at: string;
}

export interface OrgInviteRecord {
  id: string;
  org_id: string;
  email: string;
  role: OrgRole;
  invited_by: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface ProjectRecord {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  description: string | null;
  status: ProjectStatus;
  client_name: string | null;
  repo_url: string | null;
  github_identity: string | null;
  prod_url: string | null;
  staging_url: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectMembershipRecord {
  id: string;
  org_id: string;
  project_id: string;
  user_id: string;
  can_reveal_secrets: boolean;
  created_at: string;
}

export interface AccountRecord {
  id: string;
  org_id: string;
  provider: AccountProvider;
  label: string;
  account_identifier: string;
  external_id: string | null;
  dashboard_url: string | null;
  owner_user_id: string | null;
  has_credentials: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectAccountRecord {
  id: string;
  org_id: string;
  project_id: string;
  account_id: string;
  role_label: string;
  external_resource_id: string | null;
  external_resource_url: string | null;
  notes: string | null;
  created_at: string;
}

export interface SubscriptionRecord {
  id: string;
  org_id: string;
  account_id: string | null;
  vendor_name: string;
  plan_name: string;
  billing_cycle: BillingCycle;
  amount_minor: number;
  currency: string;
  renewal_date: string | null;
  auto_renew: boolean;
  owner_user_id: string | null;
  status: SubscriptionStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface EnvSetRecord {
  id: string;
  org_id: string;
  project_id: string;
  environment: EnvName;
  description: string | null;
  updated_at: string;
}

export interface EnvVarMetadataRecord {
  id: string;
  org_id: string;
  env_set_id: string;
  key: string;
  key_version: number;
  masked_hint: string;
  linked_account_id: string | null;
  is_secret: boolean;
  source: VarSource;
  updated_by: string | null;
  updated_at: string;
}

export interface ProviderConnectionSummary {
  id: string;
  org_id: string;
  provider: SyncProvider;
  label: string;
  team_id: string | null;
  last_synced_at: string | null;
  last_sync_status: string | null;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  org_id: string;
  actor_user_id: string | null;
  project_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}
