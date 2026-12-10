import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppShell } from "@/components/app-shell/app-shell";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import type { AuthProfile } from "@/features/auth/types";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("next/image", () => import("@/test/next-image"));

const ME_URL = `${getApiBaseUrl()}/me`;
const STAFF_PROFILE = createTestProfile({
  role: "staff",
  full_name: "Asha Staff",
  email: "asha@retrochibi.test",
});

function mockProfile(profile: AuthProfile) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function renderShell({
  profile = createTestProfile(),
  lowStockCount,
}: {
  profile?: AuthProfile;
  lowStockCount?: number;
} = {}) {
  mockProfile(profile);
  const fake = createFakeSupabase(createTestSession());

  const result = renderWithAuth(
    <AppShell lowStockCount={lowStockCount}>
      <h1 id="page-title" tabIndex={-1}>
        Test page
      </h1>
    </AppShell>,
    { client: fake.client },
  );

  return { ...result, fake, profile };
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  routerMock.refresh.mockReset();
  navigationMockState.pathname = "/";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("app shell navigation", () => {
  it("shows all six Owner navigation items in spec order", async () => {
    renderShell();

    const nav = await screen.findByRole("navigation", { name: "Main" });
    const labels = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent?.trim());

    expect(labels).toEqual([
      "Dashboard",
      "Inventory",
      "Sales",
      "Categories",
      "Reports",
      "Settings",
    ]);
  });

  it("shows only Dashboard, Inventory and Sales to Staff", async () => {
    renderShell({ profile: STAFF_PROFILE });

    const nav = await screen.findByRole("navigation", { name: "Main" });
    const labels = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent?.trim());

    expect(labels).toEqual(["Dashboard", "Inventory", "Sales"]);
    expect(within(nav).queryByRole("link", { name: /Categories/ })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: /Reports/ })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: /Settings/ })).not.toBeInTheDocument();
  });

  it("marks the active route and keeps detail routes on their parent item", async () => {
    navigationMockState.pathname = "/inventory/rc-pin-001";

    renderShell();

    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Inventory" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Dashboard" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("renders the low-stock placeholder count on the Inventory item", async () => {
    renderShell({ lowStockCount: 4 });

    const nav = await screen.findByRole("navigation", { name: "Main" });
    const inventory = within(nav).getByRole("link", {
      name: "Inventory, 4 low or out of stock",
    });

    expect(inventory).toHaveTextContent("4");
  });

  it("shows the page title in the top bar for the current route", async () => {
    navigationMockState.pathname = "/sales";

    renderShell();

    expect(await screen.findByText("Sales", { selector: "p" })).toBeInTheDocument();
  });
});

describe("app shell drawer", () => {
  it("opens a trapped navigation dialog and closes on Escape", async () => {
    const user = userEvent.setup();
    renderShell();
    await screen.findByRole("navigation", { name: "Main" });

    const trigger = screen.getByRole("button", { name: "Open navigation" });
    await user.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Navigation" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    for (let step = 0; step < 8; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("closes when a drawer link navigates", async () => {
    const user = userEvent.setup();
    renderShell();
    await screen.findByRole("navigation", { name: "Main" });

    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const dialog = screen.getByRole("dialog", { name: "Navigation" });

    await user.click(within(dialog).getByRole("link", { name: "Sales" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("app shell account actions", () => {
  it("opens the user menu and signs out to /login", async () => {
    const user = userEvent.setup();
    const { fake, profile } = renderShell();

    const trigger = await screen.findByRole("button", {
      name: `Account menu for ${profile.full_name}`,
    });
    await user.click(trigger);

    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText(`${profile.full_name} · Owner`)).toBeInTheDocument();

    await user.click(within(menu).getByRole("menuitem", { name: "Sign out" }));

    await waitFor(() => expect(fake.auth.signOut).toHaveBeenCalled());
    expect(routerMock.replace).toHaveBeenCalledWith("/login");
  });

  it("remembers the sidebar collapse preference", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("retro-chibi:sidebar-collapsed", "0");

    renderShell();
    await screen.findByRole("navigation", { name: "Main" });

    await user.click(screen.getByRole("button", { name: "Collapse sidebar" }));

    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await waitFor(() =>
      expect(window.localStorage.getItem("retro-chibi:sidebar-collapsed")).toBe("1"),
    );
  });
});

describe("app shell accessibility", () => {
  it("provides a working skip link and moves focus to the page heading", async () => {
    renderShell();

    const skip = await screen.findByRole("link", { name: "Skip to main content" });
    expect(skip).toHaveAttribute("href", "#main-content");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");

    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1, name: "Test page" })).toHaveFocus(),
    );
  });
});
