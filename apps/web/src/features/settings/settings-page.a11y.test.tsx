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
import { SettingsPage } from "./settings-page";
import type { SettingsSnapshot } from "./types";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

const ME_URL = `${getApiBaseUrl()}/me`;
const SETTINGS_URL = `${getApiBaseUrl()}/settings`;

let settings: SettingsSnapshot;

function renderPage() {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(SETTINGS_URL, () => HttpResponse.json({ data: settings })),
  );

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
  settings = cloneSettings();
  navigationMockState.pathname = "/settings";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("settings accessibility", () => {
  it("has no serious or critical axe violations on the business section", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Business profile" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical axe violations on the payments list", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Business profile" });
    await user.click(screen.getByRole("tab", { name: "Payments" }));
    await screen.findByRole("heading", { name: "Payment methods" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical axe violations in the add-method dialog", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Business profile" });
    await user.click(screen.getByRole("tab", { name: "Payments" }));
    await screen.findByRole("heading", { name: "Payment methods" });
    await user.click(screen.getByRole("button", { name: "Add payment method" }));
    await screen.findByRole("dialog", { name: "Add payment method" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical axe violations on the receipt section", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("heading", { name: "Business profile" });
    await user.click(screen.getByRole("tab", { name: "Receipt" }));
    await screen.findByRole("heading", { name: "Receipt" });

    const preview = screen.getByRole("region", { name: "Receipt preview" });
    expect(within(preview).getByText("Receipt preview")).toBeInTheDocument();

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });
});
