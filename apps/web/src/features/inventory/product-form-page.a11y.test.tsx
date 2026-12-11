import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { ProductFormPage } from "./product-form-page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const CATEGORIES_URL = `${API_BASE}/categories`;

function mockOwner() {
  server.use(
    http.get(ME_URL, () => HttpResponse.json({ data: createTestProfile() })),
    http.get(CATEGORIES_URL, () =>
      HttpResponse.json({
        data: [
          { id: "cat-accessories", name: "Accessories", is_active: true },
          { id: "cat-apparel", name: "Apparel", is_active: true },
        ],
      }),
    ),
  );
}

function renderForm() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<ProductFormPage mode="create" />, { client: fake.client });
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
  navigationMockState.pathname = "/inventory/new";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("product form accessibility", () => {
  it("has no serious or critical axe violations on the create form", async () => {
    mockOwner();
    renderForm();
    await screen.findByRole("heading", { name: "Add product" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations with validation errors", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderForm();
    await screen.findByText("Choose a category");

    await user.click(screen.getByRole("button", { name: "Create product" }));

    expect(screen.getByText("Check the highlighted fields and try again.")).toBeInTheDocument();
    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("has no serious or critical axe violations in the discard dialog", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderForm();

    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "Draft tote");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findByRole("dialog", { name: "Discard changes?" });

    expect(seriousOrCritical((await runAxe(document.body)).violations)).toEqual([]);
  });

  it("autofocuses the name on create and keeps focus trapped in the discard dialog", async () => {
    mockOwner();
    const user = userEvent.setup();
    renderForm();

    const name = await screen.findByRole("textbox", { name: /^Name/ });
    await waitFor(() => expect(name).toHaveFocus());

    await user.type(name, "Draft tote");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const dialog = await screen.findByRole("dialog", { name: "Discard changes?" });

    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Keep editing" })).toHaveFocus(),
    );

    for (let step = 0; step < 3; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
