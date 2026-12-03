import "server-only";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const auditEventSchema = z.object({
  orgId: z.string().uuid(),
  actorUserId: z.string().uuid().nullable(),
  projectId: z.string().uuid().nullable().optional(),
  action: z.string().min(2).max(80),
  targetType: z.string().min(2).max(80),
  targetId: z.string().min(1).max(160),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type AuditEventInput = z.infer<typeof auditEventSchema>;

export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  const parsed = auditEventSchema.parse(input);
  const admin = createAdminSupabaseClient();

  const { error } = await admin.from("audit_logs").insert({
    org_id: parsed.orgId,
    actor_user_id: parsed.actorUserId,
    project_id: parsed.projectId ?? null,
    action: parsed.action,
    target_type: parsed.targetType,
    target_id: parsed.targetId,
    metadata: parsed.metadata ?? {},
  });

  if (error) {
    throw new Error(`Failed to record audit log: ${error.message}`);
  }
}
