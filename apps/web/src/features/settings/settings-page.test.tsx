import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OwnerGuard } from "@/features/auth/role-guard";
import type { AuthProfile } from "@/features/auth/types";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { cloneSettings } from "@/test/settings-fixtures";
import { cloneUsers } from "@/test/users-fixtures";
import { SettingsPage } from "./settings-page";
import type { BusinessSettingsInput, SettingsSnapshot } from "./types";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("@/features/inventory/image", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    compressProductImage: vi.fn(async (file: File) => file),
  };
});

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const SETTINGS_URL = `${API_BASE}/settings`;
const BUSINESS_URL = `${SETTINGS_URL}/business`;
const INVENTORY_URL = `${SETTINGS_URL}/inventory`;
const RECEIPT_URL = `${SETTINGS_URL}/receipt`;
const ALERTS_URL = `${SETTINGS_URL}/alerts`;
const LOGO_URL = `${SETTINGS_URL}/logo`;
const PAYMENT_METHODS_URL = `${API_BASE}/payment-methods`;
const USERS_URL = `${API_BASE}/users`;

let settings: SettingsSnapshot;

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function serveSettings() {
  server.use(http.get(SETTINGS_URL, () => HttpResponse.json({ data: settings })));
}

function errorResponse(status: number, code: string, message: string, requestId: string) {
  return HttpResponse.json({ error: { code, message, request_id: requestId } }, { status });
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SettingsPage />, { client: fake.client });
}

async function openTab(name: string, heading: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("tab", { name }));
  await screen.findByRole("heading", { name: heading });
  return user;
}

async function openBusiness() {
  await screen.findByRole("heading", { name: "Business profile" });
}

beforeEach(() => {
  settings = cloneSettings();
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  routerMock.back.mockReset();
  routerMock.refresh.mockReset();
  navigationMockState.pathname = "/settings";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
  mockProfile();
  serveSettings();
  server.use(http.get(USERS_URL, () => HttpResponse.json({ data: cloneUsers() })));
});

describe("settings shell", () => {
  it("renders the owner tabs in order and the business section", async () => {
    renderPage();
    await openBusiness();

    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Business",
      "Inventory",
      "Payments",
      "Receipt",
      "Alerts",
      "Users",
      "Data",
    ]);
    expect(screen.getByRole("tab", { name: "Business" })).toHaveAttribute("aria-selected", "true");

    const tablist = screen.getByRole("tablist", { name: "Settings sections" });
    expect(tablist).toHaveClass(
      "overflow-x-auto",
      "md:flex-col",
      "md:overflow-visible",
      "md:border-r",
      "md:border-b-0",
    );

    expect(screen.getByRole("textbox", { name: /^Business name/ })).toHaveValue("Retro Chibi");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    const preview = screen.getByRole("region", { name: "Receipt preview" });
    expect(within(preview).getByText("Retro Chibi")).toBeInTheDocument();
    expect(
      within(preview).getByText("Thank you for shopping with Retro Chibi."),
    ).toBeInTheDocument();
  });

  it("opens a deep-linked tab and ignores an unknown tab value", async () => {
    navigationMockState.searchParams = new URLSearchParams({ tab: "payments" });
    renderPage();

    await screen.findByRole("heading", { name: "Payment methods" });
    expect(screen.getByRole("tab", { name: "Payments" })).toHaveAttribute("aria-selected", "true");
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("falls back to Business for an unknown tab value", async () => {
    navigationMockState.searchParams = new URLSearchParams({ tab: "nope" });
    renderPage();
    await openBusiness();
    expect(screen.getByRole("tab", { name: "Business" })).toHaveAttribute("aria-selected", "true");
  });

  it("moves between tabs with the arrow keys and updates the deep link", async () => {
    const user = userEvent.setup();
    renderPage();
    await openBusiness();

    const business = screen.getByRole("tab", { name: "Business" });
    business.focus();
    await user.keyboard("{ArrowRight}");

    await screen.findByRole("heading", { name: "Inventory defaults" });
    expect(screen.getByRole("tab", { name: "Inventory" })).toHaveAttribute("aria-selected", "true");
    expect(routerMock.replace).toHaveBeenCalledWith("/settings?tab=inventory", {
      scroll: false,
    });
  });

  it("shows the loading skeleton with tabs visible and then the form", async () => {
    let resolveSettings: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      resolveSettings = resolve;
    });
    server.use(http.get(SETTINGS_URL, () => pending));

    renderPage();

    expect(await screen.findByTestId("settings-loading")).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Settings sections" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /^Business name/ })).not.toBeInTheDocument();

    resolveSettings(HttpResponse.json({ data: settings }));

    await openBusiness();
  });

  it("shows a retryable error with the request ID and recovers", async () => {
    let calls = 0;
    server.use(
      http.get(SETTINGS_URL, () => {
        calls += 1;

        if (calls === 1) {
          return errorResponse(
            500,
            "INTERNAL_ERROR",
            "The settings service is unavailable.",
            "req-settings-500",
          );
        }

        return HttpResponse.json({ data: settings });
      }),
    );

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Couldn't load settings")).toBeInTheDocument();
    expect(screen.getByText("The settings service is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-settings-500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await openBusiness();
  });

  it("shows the users tab and keeps the Data placeholder", async () => {
    renderPage();
    await openBusiness();

    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Users" }));
    expect(await screen.findByRole("heading", { name: "Users" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invite user" })).toBeInTheDocument();
    expect((await screen.findAllByText("Retro Chibi Owner")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Planned in FE-SET-02.")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Data" }));
    expect(await screen.findByRole("heading", { name: "Data and exports" })).toBeInTheDocument();
    expect(screen.getByText("Planned in FE-SET-03.")).toBeInTheDocument();
  });
});

describe("business profile", () => {
  it("saves only the business section and refreshes the receipt preview", async () => {
    let patched: BusinessSettingsInput | null = null;
    server.use(
      http.patch(BUSINESS_URL, async ({ request }) => {
        patched = (await request.json()) as BusinessSettingsInput;
        const updated = { ...patched, logo_url: settings.business.logo_url };
        settings.business = updated;
        return HttpResponse.json({ data: updated });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();

    const name = screen.getByRole("textbox", { name: /^Business name/ });
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();

    await user.clear(name);
    await user.type(name, "  Retro Chibi Studio  ");
    expect(save).toBeEnabled();
    expect(
      within(screen.getByRole("region", { name: "Receipt preview" })).getByText(
        "Retro Chibi Studio",
      ),
    ).toBeInTheDocument();

    await user.click(save);

    expect(await screen.findByText("Business profile saved")).toBeInTheDocument();
    expect(patched).toMatchObject({
      business_name: "Retro Chibi Studio",
      address: "12 Bun Lane\nKolkata 700001",
      phone: "+91 98765 43210",
      email: "hello@retrochibi.test",
    });
    await waitFor(() => expect(save).toBeDisabled());
    expect(name).toHaveValue("Retro Chibi Studio");
  });

  it("invalidates /meta after a successful section save", async () => {
    server.use(
      http.patch(BUSINESS_URL, async ({ request }) => {
        const payload = (await request.json()) as BusinessSettingsInput;
        const updated = { ...payload, logo_url: settings.business.logo_url };
        settings.business = updated;
        return HttpResponse.json({ data: updated });
      }),
    );

    const user = userEvent.setup();
    const { queryClient } = renderPage();
    await openBusiness();

    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const name = screen.getByRole("textbox", { name: /^Business name/ });
    await user.clear(name);
    await user.type(name, "Retro Chibi Meta");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Business profile saved")).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["meta"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["settings"] });
  });

  it("shows inline errors and keeps save disabled for invalid fields", async () => {
    let patchCalls = 0;
    server.use(
      http.patch(BUSINESS_URL, () => {
        patchCalls += 1;
        return HttpResponse.json({ data: settings.business });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();

    const name = screen.getByRole("textbox", { name: /^Business name/ });
    const email = screen.getByRole("textbox", { name: /^Email/ });
    const phone = screen.getByRole("textbox", { name: /^Phone/ });
    const save = screen.getByRole("button", { name: "Save changes" });

    await user.clear(name);
    expect(screen.getByText("Check the highlighted fields")).toBeInTheDocument();
    expect(
      screen.getAllByText("Enter a business name between 2 and 120 characters.").length,
    ).toBeGreaterThan(0);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(save).toBeDisabled();

    await user.clear(email);
    await user.type(email, "not-an-email");
    expect(screen.getAllByText("Enter a valid email address.").length).toBeGreaterThan(0);
    expect(email).toHaveAttribute("aria-invalid", "true");

    await user.clear(phone);
    await user.type(phone, "call me");
    expect(
      screen.getAllByText("Use digits, spaces, +, - and parentheses only.").length,
    ).toBeGreaterThan(0);

    expect(save).toBeDisabled();
    expect(patchCalls).toBe(0);
  });

  it("uploads and removes the business logo", async () => {
    let uploadCalls = 0;
    let removeCalls = 0;

    server.use(
      http.post(LOGO_URL, async ({ request }) => {
        uploadCalls += 1;
        const data = await request.formData();
        const uploaded = data.get("file");
        expect(uploaded).toBeTruthy();
        expect((uploaded as { size?: number }).size).toBeGreaterThan(0);
        settings.business = {
          ...settings.business,
          logo_url: "https://cdn.retrochibi.test/branding/logo.webp",
        };
        return HttpResponse.json({ data: settings });
      }),
      http.delete(LOGO_URL, () => {
        removeCalls += 1;
        settings.business = { ...settings.business, logo_url: null };
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();

    const input = screen.getByLabelText("Logo") as HTMLInputElement;
    await user.upload(input, new File(["logo"], "logo.png", { type: "image/png" }));

    expect(await screen.findByText("Business logo updated")).toBeInTheDocument();
    expect(uploadCalls).toBe(1);
    expect(await screen.findByAltText("Current business logo")).toHaveAttribute(
      "src",
      "https://cdn.retrochibi.test/branding/logo.webp",
    );

    await user.click(screen.getByRole("button", { name: "Remove" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove the business logo?" });
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus(),
    );
    await user.click(within(dialog).getByRole("button", { name: "Remove logo" }));

    expect(await screen.findByText("Business logo removed")).toBeInTheDocument();
    expect(removeCalls).toBe(1);
    await waitFor(() =>
      expect(screen.queryByAltText("Current business logo")).not.toBeInTheDocument(),
    );
  });
});

describe("inventory defaults", () => {
  it("saves the threshold and links to the low-stock filter", async () => {
    let patched: unknown;
    server.use(
      http.patch(INVENTORY_URL, async ({ request }) => {
        patched = await request.json();
        settings.inventory = { default_low_stock_threshold: 12 };
        return HttpResponse.json({ data: settings.inventory });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Inventory", "Inventory defaults");

    const threshold = screen.getByRole("spinbutton", {
      name: /^Default low-stock threshold/,
    });
    await user.clear(threshold);
    await user.type(threshold, "12");

    expect(
      screen.getByRole("link", { name: "View products that are low in stock" }),
    ).toHaveAttribute("href", "/inventory?stock=low");

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Inventory defaults saved")).toBeInTheDocument();
    expect(patched).toEqual({ default_low_stock_threshold: 12 });
    expect(threshold).toHaveValue(12);
  });

  it("blocks a threshold above 100000", async () => {
    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Inventory", "Inventory defaults");

    const threshold = screen.getByRole("spinbutton", {
      name: /^Default low-stock threshold/,
    });
    await user.clear(threshold);
    await user.type(threshold, "100001");

    expect(
      screen.getAllByText("Enter a whole number between 0 and 100000.").length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
});

describe("receipt and alerts", () => {
  it("updates the receipt preview live and saves the footer", async () => {
    let patched: unknown;
    server.use(
      http.patch(RECEIPT_URL, async ({ request }) => {
        patched = await request.json();
        settings.receipt = { receipt_footer: "See you again soon." };
        return HttpResponse.json({ data: settings.receipt });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Receipt", "Receipt");

    const footer = screen.getByRole("textbox", { name: /^Receipt footer/ });
    const preview = screen.getByRole("region", { name: "Receipt preview" });

    await user.clear(footer);
    await user.type(footer, "See you again soon.");
    expect(within(preview).getByText("See you again soon.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Receipt settings saved")).toBeInTheDocument();
    expect(patched).toEqual({ receipt_footer: "See you again soon." });
  });

  it("saves the alerts toggle", async () => {
    let patched: unknown;
    server.use(
      http.patch(ALERTS_URL, async ({ request }) => {
        patched = await request.json();
        settings.alerts = { alerts_enabled: false };
        return HttpResponse.json({ data: settings.alerts });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Alerts", "Alerts");

    const toggle = screen.getByRole("switch", { name: "Low-stock alerts" });
    expect(toggle).toBeChecked();

    await user.click(toggle);
    expect(toggle).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Alert settings saved")).toBeInTheDocument();
    expect(patched).toEqual({ alerts_enabled: false });
  });
});

describe("payment methods", () => {
  it("adds a payment method and appends it to the list", async () => {
    let posted: unknown;
    server.use(
      http.post(PAYMENT_METHODS_URL, async ({ request }) => {
        posted = await request.json();
        const created = {
          id: "pm-wallet",
          name: (posted as { name: string }).name,
          is_active: true,
          sort_order: 40,
        };
        settings.payment_methods = [...settings.payment_methods, created];
        return HttpResponse.json({ data: created }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Payments", "Payment methods");

    await user.click(screen.getByRole("button", { name: "Add payment method" }));
    const dialog = await screen.findByRole("dialog", { name: "Add payment method" });
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });
    await waitFor(() => expect(name).toHaveFocus());
    await user.type(name, "Wallet");
    await user.click(within(dialog).getByRole("button", { name: "Add method" }));

    expect(await screen.findByText("Payment method added")).toBeInTheDocument();
    expect(posted).toEqual({ name: "Wallet" });

    const list = await screen.findByRole("list", { name: "Payment methods" });
    expect(await within(list).findByText("Wallet")).toBeInTheDocument();
  });

  it("blocks duplicate names before calling the API", async () => {
    let postCalls = 0;
    server.use(
      http.post(PAYMENT_METHODS_URL, () => {
        postCalls += 1;
        return HttpResponse.json(
          { data: { id: "pm-new", name: "Cash", is_active: true, sort_order: 40 } },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Payments", "Payment methods");

    await user.click(screen.getByRole("button", { name: "Add payment method" }));
    const dialog = await screen.findByRole("dialog", { name: "Add payment method" });
    await user.type(within(dialog).getByRole("textbox", { name: /^Name/ }), "cash");
    await user.click(within(dialog).getByRole("button", { name: "Add method" }));

    expect(
      within(dialog).getByText("A payment method with this name already exists."),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox", { name: /^Name/ })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(postCalls).toBe(0);
  });

  it("renames a method and keeps historical snapshots safe", async () => {
    let patched: unknown;
    server.use(
      http.patch(`${PAYMENT_METHODS_URL}/:id`, async ({ params, request }) => {
        patched = await request.json();
        const existing = settings.payment_methods.find((method) => method.id === params.id);
        const updated = { ...existing!, name: "UPI / QR" };
        settings.payment_methods = settings.payment_methods.map((method) =>
          method.id === updated.id ? updated : method,
        );
        return HttpResponse.json({ data: updated });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Payments", "Payment methods");

    await user.click(screen.getByRole("button", { name: "Rename UPI" }));
    const dialog = await screen.findByRole("dialog", { name: "Rename UPI" });
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });
    await user.clear(name);
    await user.type(name, "UPI / QR");
    await user.click(within(dialog).getByRole("button", { name: "Save name" }));

    expect(await screen.findByText("Payment method renamed")).toBeInTheDocument();
    expect(patched).toEqual({ name: "UPI / QR" });

    const list = await screen.findByRole("list", { name: "Payment methods" });
    expect(await within(list).findByText("UPI / QR")).toBeInTheDocument();
  });

  it("reorders methods with the up control", async () => {
    const patches: Array<{ id: string; body: unknown }> = [];
    server.use(
      http.patch(`${PAYMENT_METHODS_URL}/:id`, async ({ params, request }) => {
        const body = (await request.json()) as { sort_order: number };
        const id = String(params.id);
        patches.push({ id, body });
        const existing = settings.payment_methods.find((method) => method.id === id)!;
        const updated = { ...existing, ...body };
        settings.payment_methods = settings.payment_methods.map((method) =>
          method.id === id ? updated : method,
        );
        return HttpResponse.json({ data: updated });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Payments", "Payment methods");

    await user.click(screen.getByRole("button", { name: "Move UPI up" }));

    expect(await screen.findByText("Payment methods reordered")).toBeInTheDocument();
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches).toEqual([
      { id: "pm-upi", body: { sort_order: 10 } },
      { id: "pm-cash", body: { sort_order: 20 } },
    ]);

    const list = await screen.findByRole("list", { name: "Payment methods" });
    await waitFor(() => {
      const items = within(list).getAllByRole("listitem");
      expect(within(items[0]).getByText("UPI")).toBeInTheDocument();
    });
  });

  it("deactivates and reactivates a method", async () => {
    server.use(
      http.post(`${PAYMENT_METHODS_URL}/:id/deactivate`, ({ params }) => {
        const id = String(params.id);
        const existing = settings.payment_methods.find((method) => method.id === id)!;
        const updated = { ...existing, is_active: false };
        settings.payment_methods = settings.payment_methods.map((method) =>
          method.id === id ? updated : method,
        );
        return HttpResponse.json({ data: updated });
      }),
      http.post(`${PAYMENT_METHODS_URL}/:id/reactivate`, ({ params }) => {
        const id = String(params.id);
        const existing = settings.payment_methods.find((method) => method.id === id)!;
        const updated = { ...existing, is_active: true };
        settings.payment_methods = settings.payment_methods.map((method) =>
          method.id === id ? updated : method,
        );
        return HttpResponse.json({ data: updated });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Payments", "Payment methods");

    await user.click(screen.getByRole("button", { name: "Deactivate Cash" }));
    expect(await screen.findByText("Payment method deactivated")).toBeInTheDocument();

    const list = await screen.findByRole("list", { name: "Payment methods" });
    const cashRow = within(list).getByText("Cash").closest("li")!;
    expect(within(cashRow).getByText("Inactive")).toBeInTheDocument();
    expect(within(cashRow).getByRole("button", { name: "Reactivate Cash" })).toBeInTheDocument();

    await user.click(within(cashRow).getByRole("button", { name: "Reactivate Cash" }));
    expect(await screen.findByText("Payment method reactivated")).toBeInTheDocument();
    expect(await within(cashRow).findByText("Active")).toBeInTheDocument();
  });

  it("blocks deactivating the last active method locally", async () => {
    settings = cloneSettings({
      payment_methods: [
        { id: "pm-cash", name: "Cash", is_active: true, sort_order: 10 },
        { id: "pm-upi", name: "UPI", is_active: false, sort_order: 20 },
      ],
    });
    const deactivateCalls = vi.fn();
    server.use(
      http.post(`${PAYMENT_METHODS_URL}/:id/deactivate`, ({ params }) => {
        deactivateCalls(params.id);
        return HttpResponse.json({ data: settings.payment_methods[0] });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Payments", "Payment methods");

    await user.click(screen.getByRole("button", { name: "Deactivate Cash" }));

    expect(screen.getByText("At least one payment method must stay active.")).toBeInTheDocument();
    expect(deactivateCalls).not.toHaveBeenCalled();
  });

  it("shows the server last-active conflict without losing the list", async () => {
    server.use(
      http.post(`${PAYMENT_METHODS_URL}/:id/deactivate`, () =>
        errorResponse(
          409,
          "LAST_ACTIVE_PAYMENT_METHOD",
          "At least one payment method must stay active.",
          "req-last-active",
        ),
      ),
    );

    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Payments", "Payment methods");

    await user.click(screen.getByRole("button", { name: "Deactivate Cash" }));

    expect(
      await screen.findByText("At least one payment method must stay active."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deactivate Cash" })).toBeEnabled();
  });
});

describe("unsaved-change guard", () => {
  it("prompts before switching sections and can stay or discard", async () => {
    const user = userEvent.setup();
    renderPage();
    await openBusiness();

    const name = screen.getByRole("textbox", { name: /^Business name/ });
    await user.clear(name);
    await user.type(name, "Retro Chibi HQ");

    await user.click(screen.getByRole("tab", { name: "Inventory" }));

    const dialog = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Stay on this page" })).toHaveFocus(),
    );
    await user.click(within(dialog).getByRole("button", { name: "Stay on this page" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: /^Business name/ })).toHaveValue("Retro Chibi HQ");

    await user.click(screen.getByRole("tab", { name: "Inventory" }));
    const confirm = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    await user.click(within(confirm).getByRole("button", { name: "Discard changes" }));

    expect(await screen.findByRole("heading", { name: "Inventory defaults" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Inventory" })).toHaveAttribute("aria-selected", "true");
  });

  it("prompts before following an internal link with unsaved changes", async () => {
    const user = userEvent.setup();
    renderPage();
    await openBusiness();
    await openTab("Inventory", "Inventory defaults");

    const threshold = screen.getByRole("spinbutton", {
      name: /^Default low-stock threshold/,
    });
    await user.clear(threshold);
    await user.type(threshold, "9");

    await user.click(screen.getByRole("link", { name: "View products that are low in stock" }));

    expect(
      await screen.findByRole("dialog", { name: "Discard unsaved changes?" }),
    ).toBeInTheDocument();
    expect(routerMock.push).not.toHaveBeenCalled();
  });
});

describe("settings role boundary", () => {
  it("sends Staff direct access to /unauthorized without loading settings", async () => {
    const staff = createTestProfile({
      role: "staff",
      full_name: "Asha Staff",
      email: "asha@retrochibi.test",
    });
    const settingsRequest = vi.fn();
    mockProfile(staff);
    server.use(
      http.get(SETTINGS_URL, ({ request }) => {
        settingsRequest(request.url);
        return HttpResponse.json({ data: settings });
      }),
    );

    const fake = createFakeSupabase(createTestSession());
    renderWithAuth(
      <OwnerGuard>
        <SettingsPage />
      </OwnerGuard>,
      { client: fake.client },
    );

    expect(await screen.findByText("Access denied")).toBeInTheDocument();
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/unauthorized"));
    expect(settingsRequest).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Settings" })).not.toBeInTheDocument();
  });
});
