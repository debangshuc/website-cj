import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { OwnerGuard } from "@/features/auth/role-guard";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import type { AuthProfile } from "@/features/auth/types";

vi.mock("next/navigation", () => import("@/test/next-navigation"));

const ME_URL = `${getApiBaseUrl()}/me`;
const STAFF_PROFILE = createTestProfile({
  role: "staff",
  full_name: "Asha Staff",
  email: "asha@retrochibi.test",
});

function renderOwnerRoute(profile: AuthProfile) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
  const fake = createFakeSupabase(createTestSession());

  return renderWithAuth(
    <OwnerGuard>
      <h1>Owner only</h1>
    </OwnerGuard>,
    { client: fake.client },
  );
}

beforeEach(() => {
  routerMock.replace.mockReset();
  window.history.replaceState({}, "", "/categories");
});

describe("Owner route guard", () => {
  it("lets an Owner render the page", async () => {
    renderOwnerRoute(createTestProfile());

    expect(await screen.findByRole("heading", { name: "Owner only" })).toBeInTheDocument();
    expect(routerMock.replace).not.toHaveBeenCalledWith("/unauthorized");
  });

  it("sends Staff direct navigation to /unauthorized", async () => {
    renderOwnerRoute(STAFF_PROFILE);

    expect(await screen.findByText("Access denied")).toBeInTheDocument();
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/unauthorized"));
    expect(screen.queryByRole("heading", { name: "Owner only" })).not.toBeInTheDocument();
  });
});
