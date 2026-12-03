import { describe, expect, it } from "vitest";
import { computeSupabaseSyncPlan, fetchSupabaseProjects } from "@/lib/connectors/supabase";
import { computeVercelSyncPlan, fetchVercelProjects, mapVercelTargets } from "@/lib/connectors/vercel";

describe("Supabase and Vercel sync connectors", () => {
  it("fetches Supabase projects and computes create vs unchanged vs update diffs", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/projects")) {
        return new Response(
          JSON.stringify([
            {
              id: "xnklaxkbpnyrvuontxjk",
              name: "Flag Skool",
              organization_id: "org-supa",
              region: "eu-west-1",
              status: "ACTIVE_HEALTHY",
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify([
          { name: "anon", api_key: "eyJ_anon_1234567890" },
          { name: "service_role", api_key: "eyJ_srv_9876543210" },
        ]),
        { status: 200 },
      );
    };

    const discovered = await fetchSupabaseProjects("sbp_test_token", mockFetch);
    expect(discovered).toHaveLength(1);
    expect(discovered[0]?.apiUrl).toBe("https://xnklaxkbpnyrvuontxjk.supabase.co");

    const plan = computeSupabaseSyncPlan(
      discovered,
      [{ id: "p-1", name: "Flag Skool", slug: "flag-skool" }],
      [{ project_id: "p-1", external_resource_id: "xnklaxkbpnyrvuontxjk" }],
      [
        {
          project_id: "p-1",
          environment: "production",
          key: "NEXT_PUBLIC_SUPABASE_URL",
          masked_hint: "https://xnklaxkbpnyrvuontxjk.supabase.co",
        },
        {
          project_id: "p-1",
          environment: "production",
          key: "SUPABASE_SERVICE_ROLE_KEY",
          masked_hint: "eyJ_••••old9",
        },
      ],
    );

    expect(plan[0]?.projectAction).toBe("link_existing");
    expect(plan[0]?.envDiffs.find((d) => d.key === "NEXT_PUBLIC_SUPABASE_URL")?.action).toBe("unchanged");
    expect(plan[0]?.envDiffs.find((d) => d.key === "NEXT_PUBLIC_SUPABASE_ANON_KEY")?.action).toBe("create");
    expect(plan[0]?.envDiffs.find((d) => d.key === "SUPABASE_SERVICE_ROLE_KEY")?.action).toBe("update");
  });

  it("maps Vercel targets and flags unreadable remote encrypted vars", async () => {
    expect(mapVercelTargets(["development", "preview", "production"])).toEqual([
      "local",
      "preview",
      "production",
    ]);

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/v9/projects?")) {
        return new Response(
          JSON.stringify({
            projects: [
              {
                id: "prj_123",
                name: "flag-skool",
                framework: "nextjs",
                link: { type: "github", org: "mustangakin", repo: "flag-skool" },
                targets: { production: { alias: ["www.flagskool.com"] } },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          envs: [
            { key: "NEXT_PUBLIC_APP_URL", value: "https://www.flagskool.com", target: ["production"], type: "plain" },
            { key: "PAYSTACK_SECRET_KEY", target: ["production"], type: "encrypted" },
          ],
        }),
        { status: 200 },
      );
    };

    const discovered = await fetchVercelProjects("vercel_pat", "team_1", mockFetch);
    expect(discovered[0]?.repoUrl).toBe("https://github.com/mustangakin/flag-skool");
    expect(discovered[0]?.prodUrl).toBe("https://www.flagskool.com");

    const plan = computeVercelSyncPlan(discovered, [], [], []);
    expect(plan[0]?.projectAction).toBe("create_new");
    expect(plan[0]?.envDiffs.find((d) => d.key === "NEXT_PUBLIC_APP_URL")?.action).toBe("create");
    expect(plan[0]?.envDiffs.find((d) => d.key === "PAYSTACK_SECRET_KEY")?.action).toBe("unreadable_remote");
  });
});
