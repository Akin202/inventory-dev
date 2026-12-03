import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { Callout } from "@/components/ui/callout";
import { safeRedirectPath } from "@/lib/http";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const nextPath = safeRedirectPath(params.next ?? null, "/");

  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();
  if (data.user) {
    redirect(nextPath);
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      {params.error ? (
        <Callout tone="danger" className="mb-4 w-full max-w-[420px]">
          Authentication failed. Try signing in again.
        </Callout>
      ) : null}
      <LoginForm nextPath={nextPath} />
    </main>
  );
}
