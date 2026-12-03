import "server-only";
import { loadAccountAssignments } from "@/lib/auth/rbac";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import type {
  AccountRecord,
  AuditLogRecord,
  EnvName,
  EnvSetRecord,
  EnvVarMetadataRecord,
  OrgInviteRecord,
  OrgRole,
  ProfileRecord,
  ProjectAccountRecord,
  ProjectRecord,
  ProviderConnectionSummary,
  SubscriptionRecord,
} from "@/types/database";

export interface ProjectSummary extends ProjectRecord {
  linkedAccounts: Array<{
    id: string;
    account_id: string;
    role_label: string;
    external_resource_id: string | null;
    provider: string;
    label: string;
  }>;
  envCounts: Record<EnvName, number>;
}

export async function getOrgOverviewData(orgId: string, userId: string, role: OrgRole) {
  const admin = createAdminSupabaseClient();

  let projectQuery = admin
    .from("projects")
    .select("*")
    .eq("org_id", orgId)
    .order("updated_at", { ascending: false });

  if (role !== "admin") {
    const { data: memberships } = await admin
      .from("project_memberships")
      .select("project_id")
      .eq("org_id", orgId)
      .eq("user_id", userId);
    const allowedIds = (memberships ?? []).map((m) => m.project_id as string);
    if (allowedIds.length === 0) {
      return {
        projects: [] as ProjectSummary[],
        accountsCount: 0,
        subscriptionsCount: 0,
        envVarsCount: 0,
      };
    }
    projectQuery = projectQuery.in("id", allowedIds);
  }

  const [{ data: projects }, { count: accountsCount }, { count: subscriptionsCount }] =
    await Promise.all([
      projectQuery,
      admin.from("accounts").select("id", { count: "exact", head: true }).eq("org_id", orgId),
      admin.from("subscriptions").select("id", { count: "exact", head: true }).eq("org_id", orgId),
    ]);

  const projectRows = (projects ?? []) as ProjectRecord[];
  const projectIds = projectRows.map((p) => p.id);

  if (projectIds.length === 0) {
    return {
      projects: [] as ProjectSummary[],
      accountsCount: accountsCount ?? 0,
      subscriptionsCount: subscriptionsCount ?? 0,
      envVarsCount: 0,
    };
  }

  const [{ data: linkRows }, { data: envSets }] = await Promise.all([
    admin
      .from("project_accounts")
      .select("id, project_id, account_id, role_label, external_resource_id, accounts!inner(provider, label)")
      .in("project_id", projectIds),
    admin.from("env_sets").select("id, project_id, environment").in("project_id", projectIds),
  ]);

  const envSetIds = (envSets ?? []).map((e) => e.id as string);
  const { data: envVarRows } = envSetIds.length
    ? await admin.from("env_vars").select("id, env_set_id").in("env_set_id", envSetIds)
    : { data: [] };

  const countBySet = new Map<string, number>();
  for (const row of envVarRows ?? []) {
    const sid = row.env_set_id as string;
    countBySet.set(sid, (countBySet.get(sid) ?? 0) + 1);
  }

  const summaries: ProjectSummary[] = projectRows.map((proj) => {
    const linkedAccounts = (linkRows ?? [])
      .filter((l) => l.project_id === proj.id)
      .map((l) => {
        const acc = Array.isArray(l.accounts) ? l.accounts[0] : l.accounts;
        return {
          id: l.id as string,
          account_id: l.account_id as string,
          role_label: l.role_label as string,
          external_resource_id: l.external_resource_id as string | null,
          provider: (acc?.provider as string) ?? "other",
          label: (acc?.label as string) ?? "Account",
        };
      });

    const envCounts: Record<EnvName, number> = { local: 0, preview: 0, production: 0 };
    for (const es of envSets ?? []) {
      if (es.project_id === proj.id) {
        const envName = es.environment as EnvName;
        envCounts[envName] = countBySet.get(es.id as string) ?? 0;
      }
    }

    return {
      ...proj,
      linkedAccounts,
      envCounts,
    };
  });

  return {
    projects: summaries,
    accountsCount: accountsCount ?? 0,
    subscriptionsCount: subscriptionsCount ?? 0,
    envVarsCount: (envVarRows ?? []).length,
  };
}

export async function getProjectDetailBySlug(
  orgId: string,
  userId: string,
  role: OrgRole,
  slug: string,
) {
  const admin = createAdminSupabaseClient();
  const { data: project } = await admin
    .from("projects")
    .select("*")
    .eq("org_id", orgId)
    .eq("slug", slug)
    .maybeSingle();

  if (!project) return null;

  let canRevealSecrets = role === "admin";
  if (role !== "admin") {
    const { data: mem } = await admin
      .from("project_memberships")
      .select("can_reveal_secrets")
      .eq("project_id", project.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!mem) return null;
    canRevealSecrets = Boolean(mem.can_reveal_secrets);
  }

  const [
    { data: projectAccounts },
    { data: allAccounts },
    { data: projectSubs },
    { data: envSets },
    { data: projectMembers },
    { data: orgMembers },
    { data: allSubscriptions },
  ] = await Promise.all([
    admin
      .from("project_accounts")
      .select(
        "*, accounts!inner(id, provider, label, account_identifier, dashboard_url, encrypted_credentials)",
      )
      .eq("project_id", project.id)
      .order("created_at", { ascending: true }),
    admin
      .from("accounts")
      .select("id, provider, label, account_identifier")
      .eq("org_id", orgId)
      .order("label", { ascending: true }),
    admin
      .from("project_subscriptions")
      .select("subscriptions!inner(*)")
      .eq("project_id", project.id),
    admin.from("env_sets").select("*").eq("project_id", project.id),
    admin
      .from("project_memberships")
      .select("id, user_id, can_reveal_secrets, profiles!inner(email, full_name)")
      .eq("project_id", project.id),
    admin
      .from("org_memberships")
      .select("user_id, role, profiles!inner(email, full_name)")
      .eq("org_id", orgId),
    admin
      .from("subscriptions")
      .select("id, vendor_name, plan_name, status")
      .eq("org_id", orgId)
      .order("vendor_name"),
  ]);

  const envSetIds = (envSets ?? []).map((s) => s.id as string);
  const { data: envVars } = envSetIds.length
    ? await admin
        .from("env_vars")
        .select(
          "id, org_id, env_set_id, key, key_version, masked_hint, linked_account_id, is_secret, source, updated_by, updated_at",
        )
        .in("env_set_id", envSetIds)
        .order("key", { ascending: true })
    : { data: [] };

  return {
    project: project as ProjectRecord,
    canRevealSecrets,
    linkedAccounts: (projectAccounts ?? []).map((row) => {
      const acc = Array.isArray(row.accounts) ? row.accounts[0] : row.accounts;
      // Build the props field by field so the joined ciphertext never reaches
      // the page; it is reduced to a has_credentials flag here.
      const link: ProjectAccountRecord = {
        id: row.id as string,
        org_id: row.org_id as string,
        project_id: row.project_id as string,
        account_id: row.account_id as string,
        role_label: row.role_label as string,
        external_resource_id: (row.external_resource_id as string | null) ?? null,
        external_resource_url: (row.external_resource_url as string | null) ?? null,
        notes: (row.notes as string | null) ?? null,
        created_at: row.created_at as string,
      };
      return {
        ...link,
        account: {
          id: acc?.id as string,
          provider: acc?.provider as AccountRecord["provider"],
          label: acc?.label as string,
          account_identifier: acc?.account_identifier as string,
          dashboard_url: (acc?.dashboard_url as string | null) ?? null,
          has_credentials: Boolean(acc?.encrypted_credentials),
        },
      };
    }),
    // Only what the "link an account" picker needs; never spread DB rows into props.
    allAccounts: (allAccounts ?? []).map(
      (a): Pick<AccountRecord, "id" | "provider" | "label" | "account_identifier"> => ({
        id: a.id as string,
        provider: a.provider as AccountRecord["provider"],
        label: a.label as string,
        account_identifier: a.account_identifier as string,
      }),
    ),
    subscriptions: (projectSubs ?? []).map((row) => {
      const sub = Array.isArray(row.subscriptions) ? row.subscriptions[0] : row.subscriptions;
      return sub as SubscriptionRecord;
    }),
    allSubscriptions: (allSubscriptions ?? []) as Array<
      Pick<SubscriptionRecord, "id" | "vendor_name" | "plan_name" | "status">
    >,
    envSets: (envSets ?? []) as EnvSetRecord[],
    envVars: (envVars ?? []) as EnvVarMetadataRecord[],
    projectMembers: (projectMembers ?? []).map((m) => {
      const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      return {
        id: m.id as string,
        user_id: m.user_id as string,
        can_reveal_secrets: Boolean(m.can_reveal_secrets),
        email: (p?.email as string) ?? "",
        full_name: (p?.full_name as string | null) ?? null,
      };
    }),
    orgMembers: (orgMembers ?? []).map((m) => {
      const p = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      return {
        user_id: m.user_id as string,
        role: m.role as OrgRole,
        email: (p?.email as string) ?? "",
        full_name: (p?.full_name as string | null) ?? null,
      };
    }),
  };
}

export async function getAccountsList(
  orgId: string,
  viewer?: { userId: string; role: OrgRole },
) {
  const admin = createAdminSupabaseClient();
  const [{ data: accounts }, { data: links }] = await Promise.all([
    admin
      .from("accounts")
      .select(
        "id, org_id, provider, label, account_identifier, external_id, dashboard_url, owner_user_id, encrypted_credentials, notes, created_at, updated_at",
      )
      .eq("org_id", orgId)
      .order("provider", { ascending: true }),
    admin
      .from("project_accounts")
      .select("account_id, role_label, projects!inner(id, name, slug)")
      .eq("org_id", orgId),
  ]);

  // Which stored logins this viewer may reveal (same rule the reveal API enforces).
  const developerAssignments =
    viewer && viewer.role !== "admin"
      ? await loadAccountAssignments(
          orgId,
          viewer.userId,
          (accounts ?? []).map((a) => a.id as string),
        )
      : null;

  return (accounts ?? []).map((row) => {
    const hasCredentials = Boolean(row.encrypted_credentials);
    const canReveal =
      hasCredentials &&
      Boolean(viewer) &&
      (viewer?.role === "admin" ||
        (developerAssignments?.get(row.id as string) ?? []).some((a) => a.can_reveal_secrets));
    const linkedProjects = (links ?? [])
      .filter((l) => l.account_id === row.id)
      .map((l) => {
        const proj = Array.isArray(l.projects) ? l.projects[0] : l.projects;
        return {
          id: proj?.id as string,
          name: proj?.name as string,
          slug: proj?.slug as string,
          role_label: l.role_label as string,
        };
      });

    return {
      id: row.id as string,
      org_id: row.org_id as string,
      provider: row.provider as AccountRecord["provider"],
      label: row.label as string,
      account_identifier: row.account_identifier as string,
      external_id: row.external_id as string | null,
      dashboard_url: row.dashboard_url as string | null,
      owner_user_id: row.owner_user_id as string | null,
      has_credentials: hasCredentials,
      can_reveal: canReveal,
      notes: row.notes as string | null,
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
      linkedProjects,
    };
  });
}

export async function getSubscriptionsList(orgId: string) {
  const admin = createAdminSupabaseClient();
  const [{ data: subs }, { data: projLinks }, { data: accounts }, { data: projects }] =
    await Promise.all([
      admin.from("subscriptions").select("*").eq("org_id", orgId).order("vendor_name"),
      admin
        .from("project_subscriptions")
        .select("subscription_id, projects!inner(id, name, slug)")
        .eq("org_id", orgId),
      admin.from("accounts").select("id, label, provider").eq("org_id", orgId),
      admin.from("projects").select("id, name, slug").eq("org_id", orgId).order("name"),
    ]);

  const accountMap = new Map((accounts ?? []).map((a) => [a.id as string, a]));

  return {
    subscriptions: (subs ?? []).map((s) => ({
      ...(s as SubscriptionRecord),
      account: s.account_id ? (accountMap.get(s.account_id as string) ?? null) : null,
      projects: (projLinks ?? [])
        .filter((pl) => pl.subscription_id === s.id)
        .map((pl) => {
          const p = Array.isArray(pl.projects) ? pl.projects[0] : pl.projects;
          return {
            id: p?.id as string,
            name: p?.name as string,
            slug: p?.slug as string,
          };
        }),
    })),
    accounts: (accounts ?? []) as Array<{ id: string; label: string; provider: string }>,
    projects: (projects ?? []) as Array<{ id: string; name: string; slug: string }>,
  };
}

export async function getTeamMembersAndInvites(orgId: string) {
  const admin = createAdminSupabaseClient();
  const [{ data: members }, { data: invites }] = await Promise.all([
    admin
      .from("org_memberships")
      .select("id, org_id, user_id, role, created_at, profiles!inner(id, email, full_name, avatar_url, created_at)")
      .eq("org_id", orgId)
      .order("created_at", { ascending: true }),
    admin
      .from("org_invites")
      .select("id, org_id, email, role, invited_by, expires_at, accepted_at, created_at")
      .eq("org_id", orgId)
      .is("accepted_at", null)
      .order("created_at", { ascending: false }),
  ]);

  return {
    members: (members ?? []).map((m) => {
      const profile = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles;
      return {
        id: m.id as string,
        user_id: m.user_id as string,
        role: m.role as OrgRole,
        created_at: m.created_at as string,
        profile: profile as ProfileRecord,
      };
    }),
    invites: (invites ?? []) as OrgInviteRecord[],
  };
}

export async function getConnectorSummaries(orgId: string): Promise<ProviderConnectionSummary[]> {
  const admin = createAdminSupabaseClient();
  const { data } = await admin
    .from("provider_connections")
    .select("id, org_id, provider, label, team_id, last_synced_at, last_sync_status, created_at")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false });

  return (data ?? []) as ProviderConnectionSummary[];
}

export async function getAuditLogs(orgId: string, limit = 100) {
  const admin = createAdminSupabaseClient();
  const { data } = await admin
    .from("audit_logs")
    .select("*, profiles(email, full_name), projects(name, slug)")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(limit);

  return (data ?? []).map((row) => {
    const actor = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    const project = Array.isArray(row.projects) ? row.projects[0] : row.projects;
    return {
      ...(row as AuditLogRecord),
      actorEmail: (actor?.email as string | undefined) ?? "system",
      projectName: (project?.name as string | undefined) ?? null,
      projectSlug: (project?.slug as string | undefined) ?? null,
    };
  });
}
