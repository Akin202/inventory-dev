"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { recordAuditEvent } from "@/lib/audit";
import { requireOrgAdmin } from "@/lib/auth/rbac";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { assertAccountInOrg, assertProjectsInOrg, assertUserInOrg } from "@/lib/org-scope";
import {
  projectAccountLinkSchema,
  projectMembershipSchema,
  projectSchema,
  uuidSchema,
} from "@/lib/validations/schemas";

export async function createProjectAction(
  input: unknown,
): Promise<ActionResult<{ id: string; slug: string }>> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = projectSchema.parse(input);
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from("projects")
      .insert({
        org_id: ctx.orgId,
        name: parsed.name,
        slug: parsed.slug,
        description: parsed.description ?? null,
        status: parsed.status,
        client_name: parsed.clientName ?? null,
        repo_url: parsed.repoUrl ?? null,
        github_identity: parsed.githubIdentity ?? null,
        prod_url: parsed.prodUrl ?? null,
        staging_url: parsed.stagingUrl ?? null,
        created_by: ctx.userId,
      })
      .select("id, slug")
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message ?? "Failed to create project" };
    }

    // Create default empty env sets for local, preview, and production
    await admin.from("env_sets").insert([
      { org_id: ctx.orgId, project_id: data.id, environment: "local" },
      { org_id: ctx.orgId, project_id: data.id, environment: "preview" },
      { org_id: ctx.orgId, project_id: data.id, environment: "production" },
    ]);

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: data.id as string,
      action: "project.create",
      targetType: "project",
      targetId: data.id as string,
      metadata: { slug: data.slug },
    });

    revalidatePath("/");
    return { ok: true, data: { id: data.id as string, slug: data.slug as string } };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateProjectAction(
  projectId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    uuidSchema.parse(projectId);
    const ctx = await requireOrgAdmin();
    const parsed = projectSchema.parse(input);
    const admin = createAdminSupabaseClient();

    const { data: updated, error } = await admin
      .from("projects")
      .update({
        name: parsed.name,
        slug: parsed.slug,
        description: parsed.description ?? null,
        status: parsed.status,
        client_name: parsed.clientName ?? null,
        repo_url: parsed.repoUrl ?? null,
        github_identity: parsed.githubIdentity ?? null,
        prod_url: parsed.prodUrl ?? null,
        staging_url: parsed.stagingUrl ?? null,
      })
      .eq("id", projectId)
      .eq("org_id", ctx.orgId)
      .select("id")
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!updated) {
      return { ok: false, error: "Project not found" };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId,
      action: "project.update",
      targetType: "project",
      targetId: projectId,
      metadata: { slug: parsed.slug },
    });

    revalidatePath("/");
    revalidatePath(`/projects/${parsed.slug}`);
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function linkAccountToProjectAction(input: unknown): Promise<ActionResult> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = projectAccountLinkSchema.parse(input);
    await assertProjectsInOrg(ctx.orgId, [parsed.projectId]);
    await assertAccountInOrg(ctx.orgId, parsed.accountId);
    const admin = createAdminSupabaseClient();

    const { error } = await admin.from("project_accounts").upsert(
      {
        org_id: ctx.orgId,
        project_id: parsed.projectId,
        account_id: parsed.accountId,
        role_label: parsed.roleLabel,
        external_resource_id: parsed.externalResourceId ?? null,
        external_resource_url: parsed.externalResourceUrl ?? null,
        notes: parsed.notes ?? null,
      },
      { onConflict: "project_id,account_id,role_label" },
    );

    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: parsed.projectId,
      action: "project.link_account",
      targetType: "project_account",
      targetId: parsed.accountId,
      metadata: { roleLabel: parsed.roleLabel },
    });

    revalidatePath("/");
    revalidatePath("/accounts");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function unlinkProjectAccountAction(linkId: string): Promise<ActionResult> {
  try {
    uuidSchema.parse(linkId);
    const ctx = await requireOrgAdmin();
    const admin = createAdminSupabaseClient();

    const { data: removed, error } = await admin
      .from("project_accounts")
      .delete()
      .eq("id", linkId)
      .eq("org_id", ctx.orgId)
      .select("id")
      .maybeSingle();

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!removed) {
      return { ok: false, error: "Link not found" };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "project.unlink_account",
      targetType: "project_account",
      targetId: linkId,
    });

    revalidatePath("/");
    revalidatePath("/accounts");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function upsertProjectMemberAction(input: unknown): Promise<ActionResult> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = projectMembershipSchema.parse(input);
    await assertProjectsInOrg(ctx.orgId, [parsed.projectId]);
    await assertUserInOrg(ctx.orgId, parsed.userId);
    const admin = createAdminSupabaseClient();

    const { error } = await admin.from("project_memberships").upsert(
      {
        org_id: ctx.orgId,
        project_id: parsed.projectId,
        user_id: parsed.userId,
        can_reveal_secrets: parsed.canRevealSecrets,
      },
      { onConflict: "project_id,user_id" },
    );

    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: parsed.projectId,
      action: "project.assign_member",
      targetType: "project_membership",
      targetId: parsed.userId,
      metadata: { canRevealSecrets: parsed.canRevealSecrets },
    });

    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function removeProjectMemberAction(
  projectId: string,
  userId: string,
): Promise<ActionResult> {
  try {
    uuidSchema.parse(projectId);
    uuidSchema.parse(userId);
    const ctx = await requireOrgAdmin();
    const admin = createAdminSupabaseClient();

    const { data: removed, error } = await admin
      .from("project_memberships")
      .delete()
      .eq("project_id", projectId)
      .eq("user_id", userId)
      .eq("org_id", ctx.orgId)
      .select("id");

    if (error) {
      return { ok: false, error: error.message };
    }
    if (!removed || removed.length === 0) {
      return { ok: false, error: "That person is not assigned to this project" };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId,
      action: "project.remove_member",
      targetType: "project_membership",
      targetId: userId,
    });

    revalidatePath("/");
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}
