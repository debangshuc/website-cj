import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { server } from "@/test/msw/server";
import { routerMock } from "@/test/next-navigation";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { renderWithAuth } from "@/test/render-with-auth";
import { LoginPage } from "./pages/login-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("next/image", () => import("@/test/next-image"));

const ME_URL = `${getApiBaseUrl()}/me`;
const EMAIL = "owner@retrochibi.test";
const PASSWORD = "correct-horse";

function loginAs(fake: ReturnType<typeof createFakeSupabase>) {
  const session = createTestSession();

  fake.auth.signInWithPassword.mockImplementation(async () => {
    fake.setSession(session);
    return { data: { session, user: session.user }, error: null };
  });

  return session;
}

function meReturns(profile = createTestProfile(), status = 200) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile }, { status })));
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.refresh.mockReset();
  window.history.replaceState({}, "", "/login");
});

describe("LoginPage", () => {
  it("signs in and returns to the validated internal path", async () => {
    const fake = createFakeSupabase();
    loginAs(fake);
    meReturns();

    window.history.replaceState({}, "", "/login?returnTo=%2Finventory%3Fq%3Dpin");

    renderWithAuth(<LoginPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/), EMAIL);
    await user.type(screen.getByLabelText(/^Password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/inventory?q=pin"));
  });

  it("shows the generic invalid-credentials message", async () => {
    const fake = createFakeSupabase();

    fake.auth.signInWithPassword.mockResolvedValue({
      data: { session: null, user: null },
      error: { message: "Invalid login credentials", status: 400 },
    });

    renderWithAuth(<LoginPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/), EMAIL);
    await user.type(screen.getByLabelText(/^Password/), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("shows an inactive-account message and does not keep the session", async () => {
    const fake = createFakeSupabase();
    loginAs(fake);
    meReturns(createTestProfile({ is_active: false }), 403);

    // The API error envelope is what actually drives this branch.
    server.use(
      http.get(ME_URL, () =>
        HttpResponse.json(
          {
            error: {
              code: "ACCOUNT_INACTIVE",
              message: "This account has been deactivated.",
              request_id: "request-inactive",
            },
          },
          { status: 403 },
        ),
      ),
    );

    renderWithAuth(<LoginPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/), EMAIL);
    await user.type(screen.getByLabelText(/^Password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This account has been deactivated. Contact the owner.",
    );
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("rejects a protocol-relative returnTo", async () => {
    const fake = createFakeSupabase();
    loginAs(fake);
    meReturns();

    window.history.replaceState({}, "", "/login?returnTo=%2F%2Fevil.example");

    renderWithAuth(<LoginPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/), EMAIL);
    await user.type(screen.getByLabelText(/^Password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/"));
  });

  it("redirects an already-authenticated visitor", async () => {
    const fake = createFakeSupabase(createTestSession());
    meReturns();

    window.history.replaceState({}, "", "/login?returnTo=%2Fsales");

    renderWithAuth(<LoginPage />, { client: fake.client });

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/sales"));
  });

  it("validates fields locally before calling Supabase", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<LoginPage />, { client: fake.client });

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Enter your email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(fake.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("toggles password visibility with an accessible pressed state", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<LoginPage />, { client: fake.client });

    const user = userEvent.setup();
    const toggle = screen.getByRole("button", { name: "Show password" });

    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await user.click(toggle);

    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute("type", "text");
  });

  it("shows the session-expired notice from the query string", async () => {
    const fake = createFakeSupabase();

    window.history.replaceState({}, "", "/login?reason=expired");

    renderWithAuth(<LoginPage />, { client: fake.client });

    await waitFor(() =>
      expect(screen.getByText("Your session expired. Sign in again.")).toBeInTheDocument(),
    );
  });
});
