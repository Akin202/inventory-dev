import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SetPasswordForm } from "@/components/auth/set-password-form";

const updateUser = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  createBrowserSupabaseClient: () => ({ auth: { updateUser } }),
}));

const GOOD = "correct-horse-battery";

async function fill(newPassword: string, confirm: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("New password"), newPassword);
  await user.type(screen.getByLabelText("Confirm password"), confirm);
  await user.click(screen.getByRole("button", { name: "Save password" }));
}

describe("SetPasswordForm", () => {
  beforeEach(() => {
    updateUser.mockReset().mockResolvedValue({ error: null });
  });

  it("saves a valid password and confirms it", async () => {
    render(<SetPasswordForm isWelcome={false} />);
    await fill(GOOD, GOOD);

    expect(updateUser).toHaveBeenCalledWith({ password: GOOD });
    expect(await screen.findByText(/password saved/i)).toBeTruthy();
  });

  it("blocks a mismatched confirmation without calling Supabase", async () => {
    render(<SetPasswordForm isWelcome={false} />);
    await fill(GOOD, `${GOOD}x`);

    expect(updateUser).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/do not match/);
  });

  it("shows the Supabase error when the update fails", async () => {
    updateUser.mockResolvedValue({ error: { message: "Password is too weak" } });
    render(<SetPasswordForm isWelcome={false} />);
    await fill(GOOD, GOOD);

    expect((await screen.findByRole("alert")).textContent).toMatch(/too weak/);
  });

  it("greets a new invitee and offers to skip", () => {
    render(<SetPasswordForm isWelcome />);

    expect(screen.getByText(/welcome to the workspace/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /skip for now/i }).getAttribute("href")).toBe("/");
  });
});
