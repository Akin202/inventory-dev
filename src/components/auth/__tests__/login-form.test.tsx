import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/login-form";

const signInWithOtp = vi.fn();
const signInWithPassword = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createBrowserSupabaseClient: () => ({ auth: { signInWithOtp, signInWithPassword } }),
}));

describe("LoginForm", () => {
  beforeEach(() => {
    signInWithOtp.mockReset().mockResolvedValue({ error: null });
    signInWithPassword.mockReset().mockResolvedValue({ error: null });
  });

  it("opens on the password tab for a normal sign-in", () => {
    render(<LoginForm nextPath="/" />);

    expect(screen.getByRole("tab", { name: "Email + Password" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText(/first time here/i)).toBeNull();
  });

  it("opens on the magic link tab and explains why when coming from an invite", () => {
    render(<LoginForm nextPath="/invite/abc123token" />);

    expect(screen.getByRole("tab", { name: "Magic Link" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.getByText(/first time here/i)).toBeTruthy();
  });

  it("lets an invitee create their account through the magic link", async () => {
    const user = userEvent.setup();
    render(<LoginForm nextPath="/invite/abc123token" />);

    await user.type(screen.getByLabelText("Work email"), "new@flagiq.org");
    await user.click(screen.getByRole("button", { name: "Send Magic Link" }));

    expect(signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "new@flagiq.org",
        options: expect.objectContaining({ shouldCreateUser: true }),
      }),
    );
    expect(await screen.findByText(/same browser/i)).toBeTruthy();
  });

  it("does not create accounts from a magic link outside an invite", async () => {
    const user = userEvent.setup();
    render(<LoginForm nextPath="/" />);

    await user.click(screen.getByRole("tab", { name: "Magic Link" }));
    await user.type(screen.getByLabelText("Work email"), "someone@flagiq.org");
    await user.click(screen.getByRole("button", { name: "Send Magic Link" }));

    expect(signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({ options: expect.objectContaining({ shouldCreateUser: false }) }),
    );
  });
});
