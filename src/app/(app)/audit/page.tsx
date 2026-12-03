import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { requireOrgAdmin } from "@/lib/auth/rbac";
import { getAuditLogs } from "@/lib/inventory-queries";

export default async function AuditPage() {
  let ctx;
  try {
    ctx = await requireOrgAdmin();
  } catch {
    redirect("/");
  }

  const logs = await getAuditLogs(ctx.orgId, 120);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-fg">Security</p>
        <h1 className="mt-1 text-4xl font-semibold tracking-tight text-fg">Audit log</h1>
        <p className="mt-2 max-w-xl text-sm text-fg-muted">
          Immutable log of every secret reveal, `.env` export/import, sync run, and role change.
        </p>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Audit logs"
        className="glass table-wrapper responsive-stack"
      >
        <table>
          <thead>
            <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Project</th>
              <th className="px-4 py-3">Target</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-xs">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-fg-muted">
                  No audit events recorded yet.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="hover:bg-white/50">
                  <td data-label="Time" className="px-4 py-3 font-mono text-fg-muted">
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                  <td data-label="Actor" className="px-4 py-3 text-fg">
                    {log.actorEmail}
                  </td>
                  <td data-label="Action" className="px-4 py-3">
                    <Badge tone={log.action.includes("reveal") || log.action.includes("export") ? "warning" : "neutral"}>
                      {log.action}
                    </Badge>
                  </td>
                  <td data-label="Project" className="px-4 py-3">
                    {log.projectSlug ? (
                      <Link href={`/projects/${log.projectSlug}`} className="text-accent-fg hover:underline">
                        {log.projectName}
                      </Link>
                    ) : (
                      <span className="text-fg-subtle">Org-level</span>
                    )}
                  </td>
                  <td data-label="Target" className="px-4 py-3 font-mono text-fg-muted">
                    {log.target_type}: {log.target_id}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
