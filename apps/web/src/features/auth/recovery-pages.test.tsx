import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { server } from "@/test/msw/server";
import { routerMock } from "@/test/next-navigation";
import {
  createFakeSupabase,
  createTestProfile,
  createTestSession,
  createTestUser,
} from "@/test/fake-supabase";
import { renderWithAuth } from "@/test/render-with-auth";
import { ForgotPasswordPage } from "./pages/forgot-password-page";
import { InvitePage } from "./pages/invite-page";
import { ResetPasswordPage } from "./pages/reset-password-page";
import { UnauthorizedPage } from "./pages/unauthorized-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("next/image", () => import("@/test/next-image"));

const ME_URL = `${getApiBaseUrl()}/me`;

function mockProfile() {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })));
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.refresh.mockReset();
  window.history.replaceState({}, "", "/");
});

describe("ForgotPasswordPage", () => {
  it("shows the same confirmation and sends the reset email", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<ForgotPasswordPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/), "someone@retrochibi.test");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(
      await screen.findByText("If an account exists for that email, a reset link is on its way."),
    ).toBeInTheDocument();
    expect(fake.auth.resetPasswordForEmail).toHaveBeenCalledWith("someone@retrochibi.test", {
      redirectTo: `${window.location.origin}/reset-password`,
    });
  });

  it("validates the email before calling Supabase", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<ForgotPasswordPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByText("Enter your email address.")).toBeInTheDocument();
    expect(fake.auth.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe("ResetPasswordPage", () => {
  it("updates the password and clears the recovery session", async () => {
    const fake = createFakeSupabase(createTestSession());
    mockProfile();

    renderWithAuth(<ResetPasswordPage />, { client: fake.client });

    const user = userEvent.setup();
    const newPassword = await screen.findByLabelText(/^New password/);

    await user.type(newPassword, "a-new-password");
    await user.type(screen.getByLabelText(/^Confirm password/), "a-new-password");
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(
      await screen.findByText("Password updated. Sign in with your new password."),
    ).toBeInTheDocument();
    expect(fake.auth.updateUser).toHaveBeenCalledWith({ password: "a-new-password" });
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("shows the invalid-link state when there is no recovery session", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<ResetPasswordPage />, { client: fake.client });

    expect(
      await screen.findByText("This reset link is invalid or has expired."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  it("rejects mismatched passwords before calling Supabase", async () => {
    const fake = createFakeSupabase(createTestSession());
    mockProfile();

    renderWithAuth(<ResetPasswordPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.type(await screen.findByLabelText(/^New password/), "a-new-password");
    await user.type(screen.getByLabelText(/^Confirm password/), "different-password");
    await user.click(screen.getByRole("button", { name: "Update password" }));

    expect(await screen.findByText("Passwords do not match.")).toBeInTheDocument();
    expect(fake.auth.updateUser).not.toHaveBeenCalled();
  });
});

describe("InvitePage", () => {
  it("prefills the name, sets the password, and lands on the dashboard", async () => {
    const session = createTestSession({
      user: createTestUser({ user_metadata: { full_name: "Invited Person" } }),
    });
    const fake = createFakeSupabase(session);
    const profile = createTestProfile({ full_name: "Invited Person" });

    server.use(
      http.get(ME_URL, () => HttpResponse.json({ data: profile })),
      http.patch(ME_URL, () => HttpResponse.json({ data: profile })),
    );

    renderWithAuth(<InvitePage />, { client: fake.client });

    const user = userEvent.setup();
    const nameField = await screen.findByLabelText(/^Full name/);

    await waitFor(() => expect(nameField).toHaveValue("Invited Person"));
    await user.type(screen.getByLabelText(/^Password/), "a-new-password");
    await user.type(screen.getByLabelText(/^Confirm password/), "a-new-password");
    await user.click(screen.getByRole("button", { name: "Accept invite" }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/?welcome=1"));
    expect(fake.auth.updateUser).toHaveBeenCalledWith({
      password: "a-new-password",
      data: { full_name: "Invited Person" },
    });
  });

  it("shows the invalid-invite state without a session", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<InvitePage />, { client: fake.client });

    expect(
      await screen.findByText("This invite is no longer valid. Ask the owner to resend it."),
    ).toBeInTheDocument();
  });
});

describe("UnauthorizedPage", () => {
  it("keeps the user signed in and offers dashboard, refresh and sign out", async () => {
    const fake = createFakeSupabase(createTestSession());
    mockProfile();

    renderWithAuth(<UnauthorizedPage />, { client: fake.client });

    expect(
      await screen.findByRole("heading", { name: "You don't have access to this page" }),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
