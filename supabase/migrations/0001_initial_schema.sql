-- inventory.dev initial schema, RLS policies, and column-level secret protections
-- Run on a dedicated Supabase project only.

create extension if not exists "pgcrypto";

-- Enums
create type public.org_role as enum ('admin', 'developer');
create type public.project_status as enum ('active', 'paused', 'archived');
create type public.account_provider as enum (
  'supabase',
  'github',
  'vercel',
  'paystack',
  'resend',
  'domain',
  'gcp',
  'openai',
  'anthropic',
  'other'
);
create type public.billing_cycle as enum ('monthly', 'yearly', 'one_time', 'usage');
create type public.subscription_status as enum ('active', 'canceling', 'canceled');
create type public.env_name as enum ('local', 'preview', 'production');
create type public.var_source as enum ('manual', 'env_import', 'supabase_sync', 'vercel_sync');
create type public.sync_provider as enum ('supabase', 'vercel');

-- Updated-at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- Organizations (tenant boundary; v1 seeds FlagIQ org)
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 100),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  encrypted_dek text not null,
  dek_iv text not null,
  dek_tag text not null,
  key_version integer not null default 1,
  created_at timestamptz not null default timezone('utc', now())
);

-- Profiles synced from auth.users
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default timezone('utc', now())
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.email, ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'avatar_url', '')), '')
  )
  on conflict (id) do update
  set email = excluded.email,
      full_name = coalesce(excluded.full_name, public.profiles.full_name);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Organization memberships
create table public.org_memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.org_role not null default 'developer',
  created_at timestamptz not null default timezone('utc', now()),
  unique (org_id, user_id)
);
create index idx_org_memberships_user on public.org_memberships(user_id);

-- Invite-only onboarding tokens
create table public.org_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role public.org_role not null default 'developer',
  token_hash text not null unique,
  invited_by uuid not null references public.profiles(id) on delete restrict,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);
create index idx_org_invites_org_email on public.org_invites(org_id, lower(email));

-- Projects
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  description text,
  status public.project_status not null default 'active',
  client_name text,
  repo_url text,
  github_identity text,
  prod_url text,
  staging_url text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (org_id, slug)
);
create index idx_projects_org on public.projects(org_id);
create trigger trg_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- Per-project access for developers
create table public.project_memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  can_reveal_secrets boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  unique (project_id, user_id)
);
create index idx_project_memberships_user on public.project_memberships(user_id);

-- External accounts (Supabase orgs/projects, GitHub accounts, Vercel teams, Paystack, Resend, domains)
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider public.account_provider not null,
  label text not null check (char_length(trim(label)) between 2 and 120),
  account_identifier text not null,
  external_id text,
  dashboard_url text,
  owner_user_id uuid references public.profiles(id) on delete set null,
  encrypted_credentials text,
  cred_iv text,
  cred_tag text,
  key_version integer not null default 1,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);
create index idx_accounts_org_provider on public.accounts(org_id, provider);
create trigger trg_accounts_updated_at
  before update on public.accounts
  for each row execute function public.set_updated_at();

-- Project <-> Account links
create table public.project_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  role_label text not null check (char_length(trim(role_label)) between 1 and 80),
  external_resource_id text,
  external_resource_url text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  unique (project_id, account_id, role_label)
);
create index idx_project_accounts_project on public.project_accounts(project_id);
create index idx_project_accounts_account on public.project_accounts(account_id);

-- Subscriptions (money stored in minor integer units: kobo/cents)
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete set null,
  vendor_name text not null check (char_length(trim(vendor_name)) between 2 and 120),
  plan_name text not null,
  billing_cycle public.billing_cycle not null default 'monthly',
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  renewal_date date,
  auto_renew boolean not null default true,
  owner_user_id uuid references public.profiles(id) on delete set null,
  status public.subscription_status not null default 'active',
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);
create index idx_subscriptions_org on public.subscriptions(org_id);
create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Project <-> Subscription links
create table public.project_subscriptions (
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (project_id, subscription_id)
);

-- Environment sets per project
create table public.env_sets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  environment public.env_name not null,
  description text,
  updated_at timestamptz not null default timezone('utc', now()),
  unique (project_id, environment)
);
create index idx_env_sets_project on public.env_sets(project_id);
create trigger trg_env_sets_updated_at
  before update on public.env_sets
  for each row execute function public.set_updated_at();

-- Encrypted environment variables
create table public.env_vars (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  env_set_id uuid not null references public.env_sets(id) on delete cascade,
  key text not null check (key ~ '^[A-Za-z_][A-Za-z0-9_]*$'),
  encrypted_value text not null,
  iv text not null,
  auth_tag text not null,
  key_version integer not null default 1,
  masked_hint text not null,
  linked_account_id uuid references public.accounts(id) on delete set null,
  is_secret boolean not null default true,
  source public.var_source not null default 'manual',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now()),
  unique (env_set_id, key)
);
create index idx_env_vars_set on public.env_vars(env_set_id);
create trigger trg_env_vars_updated_at
  before update on public.env_vars
  for each row execute function public.set_updated_at();

-- Sync API provider connections (server-only access)
create table public.provider_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider public.sync_provider not null,
  label text not null check (char_length(trim(label)) between 2 and 120),
  team_id text,
  encrypted_token text not null,
  iv text not null,
  auth_tag text not null,
  key_version integer not null default 1,
  last_synced_at timestamptz,
  last_sync_status text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);
create index idx_provider_connections_org on public.provider_connections(org_id);

-- Append-only audit logs
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references public.profiles(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);
create index idx_audit_logs_org_created on public.audit_logs(org_id, created_at desc);

-- Helper functions for RLS
create or replace function public.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.org_memberships m
    where m.org_id = p_org_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_org_admin(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.org_memberships m
    where m.org_id = p_org_id
      and m.user_id = auth.uid()
      and m.role = 'admin'
  );
$$;

create or replace function public.can_access_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_project_id
      and (
        public.is_org_admin(p.org_id)
        or exists (
          select 1
          from public.project_memberships pm
          where pm.project_id = p.id
            and pm.user_id = auth.uid()
        )
      )
  );
$$;

-- Enable RLS everywhere
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.org_memberships enable row level security;
alter table public.org_invites enable row level security;
alter table public.projects enable row level security;
alter table public.project_memberships enable row level security;
alter table public.accounts enable row level security;
alter table public.project_accounts enable row level security;
alter table public.subscriptions enable row level security;
alter table public.project_subscriptions enable row level security;
alter table public.env_sets enable row level security;
alter table public.env_vars enable row level security;
alter table public.provider_connections enable row level security;
alter table public.audit_logs enable row level security;

-- Lock down direct PostgREST access to encrypted blobs and server-only tokens
revoke all on public.provider_connections from anon, authenticated;
revoke all on public.org_invites from anon;
revoke select (encrypted_dek, dek_iv, dek_tag) on public.organizations from anon, authenticated;
revoke select (encrypted_credentials, cred_iv, cred_tag) on public.accounts from anon, authenticated;
revoke select (encrypted_value, iv, auth_tag) on public.env_vars from anon, authenticated;

-- Policies
create policy "org members read org" on public.organizations
  for select to authenticated
  using (public.is_org_member(id));

create policy "users read own or org profiles" on public.profiles
  for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.org_memberships m1
      join public.org_memberships m2 on m1.org_id = m2.org_id
      where m1.user_id = auth.uid() and m2.user_id = public.profiles.id
    )
  );

create policy "users update own profile" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy "org members read memberships" on public.org_memberships
  for select to authenticated
  using (public.is_org_member(org_id));

create policy "org admins manage invites" on public.org_invites
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "members read assigned projects" on public.projects
  for select to authenticated
  using (public.can_access_project(id));

create policy "admins manage projects" on public.projects
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "members read project memberships" on public.project_memberships
  for select to authenticated
  using (public.can_access_project(project_id));

create policy "admins manage project memberships" on public.project_memberships
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "org members read accounts" on public.accounts
  for select to authenticated
  using (public.is_org_member(org_id));

create policy "admins manage accounts" on public.accounts
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "members read project accounts" on public.project_accounts
  for select to authenticated
  using (public.can_access_project(project_id));

create policy "admins manage project accounts" on public.project_accounts
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "org members read subscriptions" on public.subscriptions
  for select to authenticated
  using (public.is_org_member(org_id));

create policy "admins manage subscriptions" on public.subscriptions
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "members read project subscriptions" on public.project_subscriptions
  for select to authenticated
  using (public.can_access_project(project_id));

create policy "admins manage project subscriptions" on public.project_subscriptions
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "members read env sets" on public.env_sets
  for select to authenticated
  using (public.can_access_project(project_id));

create policy "admins manage env sets" on public.env_sets
  for all to authenticated
  using (public.is_org_admin(org_id))
  with check (public.is_org_admin(org_id));

create policy "members read env var metadata" on public.env_vars
  for select to authenticated
  using (
    exists (
      select 1 from public.env_sets es
      where es.id = env_set_id
        and public.can_access_project(es.project_id)
    )
  );

create policy "admins read audit logs" on public.audit_logs
  for select to authenticated
  using (public.is_org_admin(org_id));
