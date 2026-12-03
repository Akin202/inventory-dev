import { AcceptInviteCard } from "@/components/auth/accept-invite-card";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function AcceptInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <AcceptInviteCard token={token} userEmail={data.user?.email ?? null} />
    </main>
  );
}
