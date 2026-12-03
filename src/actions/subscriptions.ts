"use server";

import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/action-result";
import { recordAuditEvent } from "@/lib/audit";
import { AppHttpError, requireOrgAdmin } from "@/lib/auth/rbac";
import { parseMajorToMinor } from "@/lib/money";
import { assertProjectsInOrg } from "@/lib/org-scope";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { projectSubscriptionLinkSchema, subscriptionSchema } from "@/lib/validations/schemas";
import { z } from "zod";

type SubscriptionInput = z.infer<typeof subscriptionSchema>;

function toSubscriptionRow(parsed: SubscriptionInput, amountMinor: number) {
  return {
    account_id: parsed.accountId ?? null,
    vendor_name: parsed.vendorName,
    plan_name: parsed.planName,
    billing_cycle: parsed.billingCycle,
    amount_minor: amountMinor,
    currency: parsed.currency,
    renewal_date: parsed.renewalDate ?? null,
    auto_renew: parsed.autoRenew,
    status: parsed.status,
    notes: parsed.notes ?? null,
  };
}

function revalidateSubscriptionViews(): void {
  revalidatePath("/subscriptions");
  revalidatePath("/");
  revalidatePath("/projects/[slug]", "page");
}

async function requireSubscriptionInOrg(orgId: string, subscriptionId: string) {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("subscriptions")
    .select("id, vendor_name")
    .eq("id", subscriptionId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) {
    throw new Error(`Failed to load subscription: ${error.message}`);
  }
  if (!data) {
    throw new AppHttpError(404, "Subscription not found");
  }
  return data as { id: string; vendor_name: string };
}

export async function createSubscriptionAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = subscriptionSchema.parse(input);
    const amountMinor = parseMajorToMinor(parsed.amountMajor);
    await assertProjectsInOrg(ctx.orgId, parsed.projectIds);
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from("subscriptions")
      .insert({
        org_id: ctx.orgId,
        owner_user_id: parsed.ownerUserId ?? ctx.userId,
        ...toSubscriptionRow(parsed, amountMinor),
      })
      .select("id")
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message ?? "Failed to create subscription" };
    }
    const subscriptionId = data.id as string;

    if (parsed.projectIds.length > 0) {
      const { error: linkError } = await admin.from("project_subscriptions").insert(
        [...new Set(parsed.projectIds)].map((projectId) => ({
          org_id: ctx.orgId,
          project_id: projectId,
          subscription_id: subscriptionId,
        })),
      );
      if (linkError) {
        return { ok: false, error: `Subscription saved, but linking projects failed: ${linkError.message}` };
      }
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "subscription.create",
      targetType: "subscription",
      targetId: subscriptionId,
      metadata: { vendor: parsed.vendorName, amountMinor, currency: parsed.currency },
    });

    revalidateSubscriptionViews();
    return { ok: true, data: { id: subscriptionId } };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateSubscriptionAction(
  subscriptionId: string,
  input: unknown,
): Promise<ActionResult> {
  try {
    const ctx = await requireOrgAdmin();
    const id = z.string().uuid().parse(subscriptionId);
    const parsed = subscriptionSchema.parse(input);
    const amountMinor = parseMajorToMinor(parsed.amountMajor);
    await requireSubscriptionInOrg(ctx.orgId, id);
    await assertProjectsInOrg(ctx.orgId, parsed.projectIds);
    const admin = createAdminSupabaseClient();

    const { error } = await admin
      .from("subscriptions")
      .update(toSubscriptionRow(parsed, amountMinor))
      .eq("id", id)
      .eq("org_id", ctx.orgId);
    if (error) {
      return { ok: false, error: error.message };
    }

    // Sync links to exactly the submitted set.
    const { data: currentLinks, error: linksError } = await admin
      .from("project_subscriptions")
      .select("project_id")
      .eq("subscription_id", id)
      .eq("org_id", ctx.orgId);
    if (linksError) {
      return { ok: false, error: linksError.message };
    }
    const current = new Set((currentLinks ?? []).map((l) => l.project_id as string));
    const wanted = new Set(parsed.projectIds);
    const toRemove = [...current].filter((p) => !wanted.has(p));
    const toAdd = [...wanted].filter((p) => !current.has(p));

    if (toRemove.length > 0) {
      const { error: delError } = await admin
        .from("project_subscriptions")
        .delete()
        .eq("subscription_id", id)
        .eq("org_id", ctx.orgId)
        .in("project_id", toRemove);
      if (delError) {
        return { ok: false, error: delError.message };
      }
    }
    if (toAdd.length > 0) {
      const { error: addError } = await admin.from("project_subscriptions").insert(
        toAdd.map((projectId) => ({ org_id: ctx.orgId, project_id: projectId, subscription_id: id })),
      );
      if (addError) {
        return { ok: false, error: addError.message };
      }
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "subscription.update",
      targetType: "subscription",
      targetId: id,
      metadata: {
        vendor: parsed.vendorName,
        amountMinor,
        currency: parsed.currency,
        projectsAdded: toAdd.length,
        projectsRemoved: toRemove.length,
      },
    });

    revalidateSubscriptionViews();
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function linkSubscriptionToProjectAction(input: unknown): Promise<ActionResult> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = projectSubscriptionLinkSchema.parse(input);
    const sub = await requireSubscriptionInOrg(ctx.orgId, parsed.subscriptionId);
    await assertProjectsInOrg(ctx.orgId, [parsed.projectId]);
    const admin = createAdminSupabaseClient();

    const { error } = await admin.from("project_subscriptions").upsert(
      { org_id: ctx.orgId, project_id: parsed.projectId, subscription_id: parsed.subscriptionId },
      { onConflict: "project_id,subscription_id" },
    );
    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: parsed.projectId,
      action: "subscription.link",
      targetType: "subscription",
      targetId: parsed.subscriptionId,
      metadata: { vendor: sub.vendor_name },
    });

    revalidateSubscriptionViews();
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function unlinkSubscriptionFromProjectAction(input: unknown): Promise<ActionResult> {
  try {
    const ctx = await requireOrgAdmin();
    const parsed = projectSubscriptionLinkSchema.parse(input);
    const admin = createAdminSupabaseClient();

    const { error } = await admin
      .from("project_subscriptions")
      .delete()
      .eq("org_id", ctx.orgId)
      .eq("project_id", parsed.projectId)
      .eq("subscription_id", parsed.subscriptionId);
    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      projectId: parsed.projectId,
      action: "subscription.unlink",
      targetType: "subscription",
      targetId: parsed.subscriptionId,
    });

    revalidateSubscriptionViews();
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteSubscriptionAction(subscriptionId: string): Promise<ActionResult> {
  try {
    const ctx = await requireOrgAdmin();
    const id = z.string().uuid().parse(subscriptionId);
    const admin = createAdminSupabaseClient();

    const { error } = await admin
      .from("subscriptions")
      .delete()
      .eq("id", id)
      .eq("org_id", ctx.orgId);

    if (error) {
      return { ok: false, error: error.message };
    }

    await recordAuditEvent({
      orgId: ctx.orgId,
      actorUserId: ctx.userId,
      action: "subscription.delete",
      targetType: "subscription",
      targetId: id,
    });

    revalidateSubscriptionViews();
    return { ok: true };
  } catch (err) {
    return toActionError(err);
  }
}
