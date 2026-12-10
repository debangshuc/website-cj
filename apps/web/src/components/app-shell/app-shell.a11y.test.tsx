import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { AppShell } from "@/components/app-shell/app-shell";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("next/image", () => import("@/test/next-image"));

const ME_URL = `${getApiBaseUrl()}/me`;

/* jsdom has no layout, so axe's colour-contrast rule cannot run here. */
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

function renderShell() {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })));
  const fake = createFakeSupabase(createTestSession());

  return renderWithAuth(
    <AppShell>
      <h1 id="page-title" tabIndex={-1}>
        Dashboard
      </h1>
      <p>Placeholder content for FND-07.</p>
    </AppShell>,
    { client: fake.client },
  );
}

beforeEach(() => {
  navigationMockState.pathname = "/";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("app shell accessibility", () => {
  it("has no serious or critical axe violations", async () => {
    renderShell();
    await screen.findByRole("navigation", { name: "Main" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical violations with the drawer open", async () => {
    const user = userEvent.setup();
    renderShell();
    await screen.findByRole("navigation", { name: "Main" });

    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    await screen.findByRole("dialog", { name: "Navigation" });

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });
});
