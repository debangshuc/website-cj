import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useAuth } from "./use-auth";
import { getApiBaseUrl } from "@/lib/api";
import { server } from "@/test/msw/server";
import { routerMock } from "@/test/next-navigation";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { renderWithAuth } from "@/test/render-with-auth";

vi.mock("next/navigation", () => import("@/test/next-navigation"));

const ME_URL = `${getApiBaseUrl()}/me`;

function AuthProbe() {
  const { signIn, signOut, status, user } = useAuth();

  return (
    <div>
      <p data-testid="status">{status}</p>
      <p data-testid="user">{user?.full_name ?? "none"}</p>
      <button onClick={() => void signIn("owner@retrochibi.test", "correct-horse")} type="button">
        Sign in
      </button>
      <button onClick={() => void signOut()} type="button">
        Sign out
      </button>
    </div>
  );
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.refresh.mockReset();
  window.history.replaceState({}, "", "/");
});

describe("AuthProvider", () => {
  it("signs in once and loads the profile from /me", async () => {
    const fake = createFakeSupabase();
    const session = createTestSession();
    const profile = createTestProfile();
    const user = userEvent.setup();
    let meCalls = 0;
    let authorization: string | null = null;

    fake.auth.signInWithPassword.mockImplementation(async () => {
      fake.setSession(session);
      return { data: { session, user: session.user }, error: null };
    });

    server.use(
      http.get(ME_URL, ({ request }) => {
        meCalls += 1;
        authorization = request.headers.get("authorization");
        return HttpResponse.json({ data: profile });
      }),
    );

    renderWithAuth(<AuthProbe />, { client: fake.client });

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated"));

    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));
    expect(screen.getByTestId("user")).toHaveTextContent(profile.full_name);
    expect(meCalls).toBe(1);
    expect(authorization).toBe(`Bearer ${session.access_token}`);
    expect(fake.auth.signOut).not.toHaveBeenCalled();
  });

  it("signs out and clears the query cache", async () => {
    const fake = createFakeSupabase(createTestSession());
    const user = userEvent.setup();

    server.use(http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })));

    const { queryClient } = renderWithAuth(<AuthProbe />, { client: fake.client });
    const clearSpy = vi.spyOn(queryClient, "clear");

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authenticated"));

    await user.click(screen.getByRole("button", { name: "Sign out" }));

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated"));
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(clearSpy).toHaveBeenCalled();
  });

  it("clears the session and cache when the profile is inactive", async () => {
    const fake = createFakeSupabase(createTestSession());
    const profile = createTestProfile({ is_active: false });
    let signOutCalls = 0;

    fake.auth.signOut.mockImplementation(async () => {
      signOutCalls += 1;
      return { error: null };
    });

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

    const { queryClient } = renderWithAuth(<AuthProbe />, { client: fake.client });
    const clearSpy = vi.spyOn(queryClient, "clear");

    await waitFor(() => expect(signOutCalls).toBe(1));

    expect(clearSpy).toHaveBeenCalled();
    expect(routerMock.replace).toHaveBeenCalledWith("/login?reason=inactive");
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });

    // Keep the profile variable referenced so the fixture matches the API shape.
    expect(profile.is_active).toBe(false);
  });

  it("refreshes once, then signs out and redirects when refresh fails", async () => {
    const fake = createFakeSupabase(createTestSession());
    let attempts = 0;

    server.use(
      http.get(ME_URL, () => {
        attempts += 1;
        return HttpResponse.json(
          {
            error: {
              code: "TOKEN_EXPIRED",
              message: "Token expired",
              request_id: "request-expired",
            },
          },
          { status: 401 },
        );
      }),
    );

    const { queryClient } = renderWithAuth(<AuthProbe />, { client: fake.client });
    const clearSpy = vi.spyOn(queryClient, "clear");

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login?reason=expired"));

    expect(fake.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(attempts).toBe(1);
    expect(fake.auth.signOut).toHaveBeenCalledTimes(1);
    expect(clearSpy).toHaveBeenCalled();
  });

  it("preserves the current path when signing out after expiry", async () => {
    const fake = createFakeSupabase(createTestSession());

    window.history.replaceState({}, "", "/inventory?q=pin");

    server.use(
      http.get(ME_URL, () =>
        HttpResponse.json(
          { error: { code: "TOKEN_EXPIRED", message: "Expired" } },
          { status: 401 },
        ),
      ),
    );

    renderWithAuth(<AuthProbe />, { client: fake.client });

    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith(
        "/login?returnTo=%2Finventory%3Fq%3Dpin&reason=expired",
      ),
    );
  });
});
