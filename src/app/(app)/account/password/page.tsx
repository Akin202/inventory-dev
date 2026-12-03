import { SetPasswordForm } from "@/components/auth/set-password-form";

export const metadata = { title: "Set password | inventory.dev" };

export default async function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ welcome?: string }>;
}) {
  const { welcome } = await searchParams;
  return (
    <div className="py-6 sm:py-10">
      <SetPasswordForm isWelcome={welcome === "1"} />
    </div>
  );
}
