import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { server } from "@/test/msw/server";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { renderWithAuth } from "@/test/render-with-auth";
import { ForgotPasswordPage } from "./pages/forgot-password-page";
import { InvitePage } from "./pages/invite-page";
import { LoginPage } from "./pages/login-page";
import { ResetPasswordPage } from "./pages/reset-password-page";
import { UnauthorizedPage } from "./pages/unauthorized-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("next/image", () => import("@/test/next-image"));

const ME_URL = `${getApiBaseUrl()}/me`;

async function runAxe(container: HTMLElement) {
  return axe.run(container, {
    runOnly: {
      type: "tag",
      values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
    },
    rules: {
      "color-contrast": { enabled: false },
    },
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

function mockSignedIn() {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.patch(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
  );
}

beforeEach(() => {
  window.history.replaceState({}, "", "/login");
});

describe("auth page accessibility", () => {
  it("login has no serious or critical axe violations", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<LoginPage />, { client: fake.client });

    await screen.findByRole("heading", { level: 1, name: "Sign in" });
    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("forgot password has no serious or critical axe violations", async () => {
    const fake = createFakeSupabase();

    renderWithAuth(<ForgotPasswordPage />, { client: fake.client });

    await screen.findByRole("heading", { level: 1, name: "Forgot password" });
    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("reset password has no serious or critical axe violations", async () => {
    const fake = createFakeSupabase(createTestSession());
    mockSignedIn();

    renderWithAuth(<ResetPasswordPage />, { client: fake.client });

    await screen.findByLabelText(/New password/);
    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("invite has no serious or critical axe violations", async () => {
    const fake = createFakeSupabase(createTestSession());
    mockSignedIn();

    renderWithAuth(<InvitePage />, { client: fake.client });

    await screen.findByLabelText(/Full name/);
    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("unauthorized has no serious or critical axe violations", async () => {
    const fake = createFakeSupabase(createTestSession());
    mockSignedIn();

    renderWithAuth(<UnauthorizedPage />, { client: fake.client });

    await screen.findByRole("heading", {
      level: 1,
      name: "You don't have access to this page",
    });
    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });
});
