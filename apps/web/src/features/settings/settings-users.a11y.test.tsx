import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { cloneSettings } from "@/test/settings-fixtures";
import { BASE_USERS, cloneUsers } from "@/test/users-fixtures";
import { SettingsPage } from "./settings-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const SETTINGS_URL = `${API_BASE}/settings`;
const USERS_URL = `${API_BASE}/users`;

function renderUsersTab() {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(SETTINGS_URL, () => HttpResponse.json({ data: cloneSettings() })),
    http.get(USERS_URL, () => HttpResponse.json({ data: cloneUsers(BASE_USERS) })),
  );

  navigationMockState.pathname = "/settings";
  navigationMockState.searchParams = new URLSearchParams({ tab: "users" });
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SettingsPage />, { client: fake.client });
}

async function runAxe(container: HTMLElement) {
  return axe.run(container, {
    runOnly: {
      type: "tag",
      values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
    },
    rules: { "color-contrast": { enabled: false } },
  });
}

function seriousOrCritical(violations: Awaited<ReturnType<typeof runAxe>>["violations"]) {
  return violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => node.target.join(" ")),
    }));
}

beforeEach(() => {
  navigationMockState.pathname = "/settings";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("users accessibility", () => {
  it("has no serious or critical axe violations on the users list", async () => {
    renderUsersTab();
    await screen.findByTestId("users-table-view");

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical axe violations in the invite dialog", async () => {
    const user = userEvent.setup();
    renderUsersTab();
    await screen.findByTestId("users-table-view");
    await user.click(screen.getByRole("button", { name: "Invite user" }));
    await screen.findByRole("dialog", { name: "Invite user" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical axe violations in the role dialog", async () => {
    const user = userEvent.setup();
    renderUsersTab();
    const table = await screen.findByTestId("users-table-view");
    await user.click(within(table).getByRole("button", { name: "Actions for Asha Staff" }));
    const menu = await screen.findByRole("menu");
    await user.click(within(menu).getByRole("menuitem", { name: "Make owner" }));
    await screen.findByRole("dialog", { name: "Make Asha Staff an Owner?" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });
});
