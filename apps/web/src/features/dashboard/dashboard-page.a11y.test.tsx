import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { emptyDashboard, ownerDashboard, staffDashboard } from "@/test/dashboard-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import type { DashboardData } from "./types";
import { DashboardPage } from "./dashboard-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const DASHBOARD_URL = `${API_BASE}/dashboard`;

function mockProfile(staff = false) {
  server.use(
    http.get(ME_URL, () =>
      HttpResponse.json({
        data: createTestProfile(
          staff ? { role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" } : {},
        ),
      }),
    ),
  );
}

function mockDashboard(data: DashboardData = ownerDashboard()) {
  server.use(http.get(DASHBOARD_URL, () => HttpResponse.json({ data })));
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<DashboardPage />, { client: fake.client });
}

async function runAxe(container: HTMLElement) {
  return axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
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
  navigationMockState.pathname = "/";
  navigationMockState.searchParams = new URLSearchParams();
  window.history.replaceState({}, "", "/");
  window.localStorage.clear();
});

describe("dashboard accessibility", () => {
  it("has no serious or critical axe violations for the Owner dashboard", async () => {
    mockProfile();
    mockDashboard();
    renderPage();
    await screen.findByText("₹1.84L");

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the Staff dashboard", async () => {
    mockProfile(true);
    mockDashboard(staffDashboard());
    renderPage();
    await screen.findByTestId("staff-kpis");

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations for the empty dashboard", async () => {
    mockProfile();
    mockDashboard(emptyDashboard());
    renderPage();
    await screen.findByText("No products yet");

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with the custom range dialog open", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("₹1.84L");

    await user.click(screen.getByRole("button", { name: /Date range/ }));
    await user.click(
      within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Custom range/ }),
    );
    await screen.findByRole("dialog", { name: "Custom range" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("opens the date menu from the keyboard and restores focus on Escape", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("₹1.84L");

    const trigger = screen.getByRole("button", { name: /Date range/ });
    trigger.focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByRole("menu")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("traps focus in the custom range dialog and closes it from the keyboard", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("₹1.84L");

    await user.click(screen.getByRole("button", { name: /Date range/ }));
    await user.click(
      within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Custom range/ }),
    );

    const dialog = await screen.findByRole("dialog", { name: "Custom range" });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    for (let step = 0; step < 4; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("closes the custom range dialog with Escape", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("₹1.84L");

    await user.click(screen.getByRole("button", { name: /Date range/ }));
    await user.click(
      within(await screen.findByRole("menu")).getByRole("menuitem", { name: /Custom range/ }),
    );

    const dialog = await screen.findByRole("dialog", { name: "Custom range" });
    fireEvent.keyDown(dialog, { code: "Escape", key: "Escape", keyCode: 27 });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("operates the granularity and best-seller toggles from the keyboard", async () => {
    mockProfile();
    mockDashboard();
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("₹1.84L");

    const granularity = screen.getByRole("group", { name: "Chart granularity" });
    const month = within(granularity).getByRole("button", { name: "Month" });
    month.focus();
    await user.keyboard("{Enter}");
    expect(month).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Monthly totals")).toBeInTheDocument();

    const metric = screen.getByRole("group", { name: "Best seller metric" });
    const revenue = within(metric).getByRole("button", { name: "Revenue" });
    revenue.focus();
    await user.keyboard("{Enter}");
    expect(revenue).toHaveAttribute("aria-pressed", "true");
  });

  it("exposes a text summary and hidden data table for the chart", async () => {
    mockProfile();
    mockDashboard();
    renderPage();
    await screen.findByText("₹1.84L");

    const chart = screen.getByRole("figure");
    expect(
      within(chart).getByText(
        "Revenue was ₹1,84,250.00 and gross profit ₹75,830.00 across 174 sales.",
      ),
    ).toBeInTheDocument();
    expect(
      within(chart).getByRole("table", { name: "Sales performance data" }),
    ).toBeInTheDocument();
  });
});
