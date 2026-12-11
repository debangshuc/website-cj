import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OwnerGuard } from "@/features/auth/role-guard";
import { navItemsForRole } from "@/components/app-shell/navigation";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import type { AuthProfile } from "@/features/auth/types";
import { CategoriesPage } from "./categories-page";
import type { Category } from "./types";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const CATEGORIES_URL = `${API_BASE}/categories`;

function category(overrides: Partial<Category> & Pick<Category, "name">): Category {
  return {
    id: `cat-${overrides.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    description: null,
    is_active: true,
    product_count: 0,
    created_at: "2026-12-11T00:00:00Z",
    updated_at: "2026-12-11T00:00:00Z",
    ...overrides,
  };
}

const ACCESSORIES = category({
  name: "Accessories",
  description: "Bags, pins and small goods",
  product_count: 24,
});
const APPAREL = category({ name: "Apparel", description: "Tees and hoodies", product_count: 18 });
const STATIONERY = category({ name: "Stationery", description: "Notebooks and pens" });
const VINTAGE = category({
  name: "Vintage",
  description: "Retired prints",
  is_active: false,
});

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function mockCategories(categories: Category[]) {
  server.use(http.get(CATEGORIES_URL, () => HttpResponse.json({ data: categories })));
}

function renderPage() {
  const fake = createFakeSupabase(createTestSession());

  return renderWithAuth(<CategoriesPage />, { client: fake.client });
}

async function openRowMenu(name: string) {
  const user = userEvent.setup();
  const table = await screen.findByRole("table", { name: "Categories" });
  await user.click(within(table).getByRole("button", { name: `Actions for ${name}` }));
  return { user, menu: await screen.findByRole("menu") };
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  navigationMockState.pathname = "/categories";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
});

describe("categories list", () => {
  it("shows name, description, active-product count and status alphabetically", async () => {
    mockProfile();
    mockCategories([STATIONERY, VINTAGE, ACCESSORIES, APPAREL]);
    renderPage();

    const table = await screen.findByRole("table", { name: "Categories" });
    const bodyRows = within(table).getAllByRole("row").slice(1);
    const names = bodyRows.map((row) => within(row).getAllByRole("cell")[0].textContent);

    expect(names).toEqual(["Accessories", "Apparel", "Stationery", "Vintage"]);
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Name", "Description", "Products", "Status", "Actions"]);

    const accessoriesRow = within(table).getByRole("row", { name: /Accessories/ });
    expect(within(accessoriesRow).getByText("Bags, pins and small goods")).toBeInTheDocument();
    expect(within(accessoriesRow).getByText("Active")).toBeInTheDocument();

    const countLink = within(accessoriesRow).getByRole("link", {
      name: "View 24 products in Accessories",
    });
    expect(countLink).toHaveAttribute("href", "/inventory?category=cat-accessories");
    expect(countLink).toHaveTextContent("24");

    const vintageRow = within(table).getByRole("row", { name: /Vintage/ });
    expect(within(vintageRow).getByText("Inactive")).toBeInTheDocument();
    expect(within(vintageRow).queryByText("Active")).not.toBeInTheDocument();
  });

  it("uses mobile cards below 768px and the table from 768px", async () => {
    mockProfile();
    mockCategories([ACCESSORIES]);
    renderPage();

    const tableView = await screen.findByTestId("categories-table-view");
    const cardView = screen.getByTestId("categories-card-view");

    expect(tableView).toHaveClass("hidden", "md:block");
    expect(cardView).toHaveClass("md:hidden");
    expect(within(cardView).getByText("Accessories")).toBeInTheDocument();
    expect(
      within(cardView).getByRole("link", { name: "View 24 products in Accessories" }),
    ).toHaveAttribute("href", "/inventory?category=cat-accessories");
    expect(within(cardView).getByRole("button", { name: "Actions for Accessories" })).toBeVisible();
  });

  it("shows a friendly empty state with an add action", async () => {
    mockProfile();
    mockCategories([]);
    renderPage();

    expect(await screen.findByText("No categories yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add your first category" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows a page error with the request ID and retries successfully", async () => {
    let calls = 0;
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => {
        calls += 1;

        if (calls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "INTERNAL_ERROR",
                message: "The catalogue is unavailable.",
                request_id: "req-categories-500",
              },
            },
            { status: 500 },
          );
        }

        return HttpResponse.json({ data: [ACCESSORIES] });
      }),
    );

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Couldn't load categories")).toBeInTheDocument();
    expect(screen.getByText("The catalogue is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-categories-500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    const table = await screen.findByRole("table", { name: "Categories" });
    expect(within(table).getByText("Accessories")).toBeInTheDocument();
  });

  it("shows a loading state while the first request is pending", async () => {
    let resolveRequest: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      resolveRequest = resolve;
    });

    mockProfile();
    server.use(http.get(CATEGORIES_URL, () => pending));
    renderPage();

    expect(await screen.findByTestId("categories-loading")).toBeInTheDocument();
    expect(screen.queryByText("No categories yet")).not.toBeInTheDocument();

    resolveRequest(HttpResponse.json({ data: [ACCESSORIES] }));

    const table = await screen.findByRole("table", { name: "Categories" });
    expect(within(table).getByText("Accessories")).toBeInTheDocument();
  });
});

describe("category create and edit", () => {
  it("creates a category, validates the payload and refreshes the list", async () => {
    let categories = [ACCESSORIES, APPAREL];
    let posted: unknown;
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => HttpResponse.json({ data: categories })),
      http.post(CATEGORIES_URL, async ({ request }) => {
        posted = await request.json();
        const created = category({
          name: "Stationery",
          description: "Notebooks and pens",
        });
        categories = [...categories, created];
        return HttpResponse.json({ data: created }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Categories" });

    await user.click(screen.getByRole("button", { name: "Add category" }));
    const dialog = await screen.findByRole("dialog", { name: "Add category" });
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });

    await waitFor(() => expect(name).toHaveFocus());
    await user.type(name, "Stationery");
    await user.type(
      within(dialog).getByRole("textbox", { name: "Description" }),
      "Notebooks and pens",
    );
    await user.click(within(dialog).getByRole("button", { name: "Create category" }));

    expect(await screen.findByText("Category created")).toBeInTheDocument();
    expect(posted).toEqual({ name: "Stationery", description: "Notebooks and pens" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await waitFor(() => {
      const table = screen.getByRole("table", { name: "Categories" });
      expect(within(table).getByText("Stationery")).toBeInTheDocument();
    });
  });

  it("blocks an empty name and a duplicate name before calling the API", async () => {
    let postCalls = 0;
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => HttpResponse.json({ data: [ACCESSORIES] })),
      http.post(CATEGORIES_URL, () => {
        postCalls += 1;
        return HttpResponse.json({ data: ACCESSORIES }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Categories" });

    await user.click(screen.getByRole("button", { name: "Add category" }));
    const dialog = await screen.findByRole("dialog", { name: "Add category" });
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });

    await user.click(within(dialog).getByRole("button", { name: "Create category" }));
    expect(within(dialog).getByText("Enter a category name.")).toBeInTheDocument();

    await user.type(name, "accessories");
    await user.click(within(dialog).getByRole("button", { name: "Create category" }));
    expect(
      within(dialog).getByText("A category with this name already exists."),
    ).toBeInTheDocument();
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(postCalls).toBe(0);
  });

  it("shows a server duplicate 409 inline and keeps the dialog open", async () => {
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => HttpResponse.json({ data: [ACCESSORIES] })),
      http.post(CATEGORIES_URL, () =>
        HttpResponse.json(
          {
            error: {
              code: "DUPLICATE_CATEGORY",
              message: "A category with this name already exists.",
              request_id: "req-duplicate",
            },
          },
          { status: 409 },
        ),
      ),
    );

    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Categories" });

    await user.click(screen.getByRole("button", { name: "Add category" }));
    const dialog = await screen.findByRole("dialog", { name: "Add category" });
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });

    await user.type(name, "Zines");
    await user.click(within(dialog).getByRole("button", { name: "Create category" }));

    expect(
      await within(dialog).findByText("A category with this name already exists."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Add category" })).toBeInTheDocument();
    expect(name).toHaveAttribute("aria-invalid", "true");
  });

  it("edits a category and refreshes the row", async () => {
    let categories = [ACCESSORIES];
    let patched: unknown;
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => HttpResponse.json({ data: categories })),
      http.patch(`${CATEGORIES_URL}/:id`, async ({ params, request }) => {
        patched = await request.json();
        const updated = {
          ...ACCESSORIES,
          id: String(params.id),
          name: "Bags & Accessories",
          description: "Bags, pins and small goods",
          updated_at: "2026-12-11T01:00:00Z",
        };
        categories = [updated];
        return HttpResponse.json({ data: updated });
      }),
    );

    renderPage();
    const { user, menu } = await openRowMenu("Accessories");
    await user.click(within(menu).getByRole("menuitem", { name: "Edit" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit Accessories" });
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });
    expect(name).toHaveValue("Accessories");

    await user.clear(name);
    await user.type(name, "Bags & Accessories");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Category updated")).toBeInTheDocument();
    expect(patched).toEqual({
      name: "Bags & Accessories",
      description: "Bags, pins and small goods",
    });

    await waitFor(() => {
      const table = screen.getByRole("table", { name: "Categories" });
      expect(within(table).getByText("Bags & Accessories")).toBeInTheDocument();
    });
  });
});

describe("category lifecycle", () => {
  it("blocks deactivation locally when active products reference the category", async () => {
    let deactivateCalls = 0;
    mockProfile();
    mockCategories([ACCESSORIES]);
    server.use(
      http.post(`${CATEGORIES_URL}/:id/deactivate`, () => {
        deactivateCalls += 1;
        return HttpResponse.json({ data: ACCESSORIES });
      }),
    );

    renderPage();
    const { user, menu } = await openRowMenu("Accessories");
    await user.click(within(menu).getByRole("menuitem", { name: "Deactivate" }));

    const dialog = await screen.findByRole("dialog", { name: "Deactivate Accessories?" });
    expect(
      within(dialog).getByText(
        "This category has 24 active products. Move them to another category first.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "View products" })).toHaveAttribute(
      "href",
      "/inventory?category=cat-accessories",
    );
    expect(within(dialog).getByRole("button", { name: "Deactivate" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(deactivateCalls).toBe(0);
  });

  it("deactivates an unused category and shows the inactive state", async () => {
    let categories = [STATIONERY];
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => HttpResponse.json({ data: categories })),
      http.post(`${CATEGORIES_URL}/:id/deactivate`, () => {
        const inactive = { ...STATIONERY, is_active: false };
        categories = [inactive];
        return HttpResponse.json({ data: inactive });
      }),
    );

    renderPage();
    const { user, menu } = await openRowMenu("Stationery");
    await user.click(within(menu).getByRole("menuitem", { name: "Deactivate" }));

    const dialog = await screen.findByRole("dialog", { name: "Deactivate Stationery?" });
    expect(within(dialog).queryByText(/active products/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Deactivate" }));

    expect(await screen.findByText("Category deactivated")).toBeInTheDocument();

    await waitFor(() => {
      const table = screen.getByRole("table", { name: "Categories" });
      expect(within(table).getByText("Inactive")).toBeInTheDocument();
      expect(
        within(table).getByRole("button", { name: "Actions for Stationery" }),
      ).toBeInTheDocument();
    });
  });

  it("shows the CATEGORY_IN_USE server count and blocks the confirm action", async () => {
    mockProfile();
    mockCategories([STATIONERY]);
    server.use(
      http.post(`${CATEGORIES_URL}/:id/deactivate`, () =>
        HttpResponse.json(
          {
            error: {
              code: "CATEGORY_IN_USE",
              message: "Category has active products.",
              details: { product_count: 4 },
              request_id: "req-in-use",
            },
          },
          { status: 409 },
        ),
      ),
    );

    renderPage();
    const { user, menu } = await openRowMenu("Stationery");
    await user.click(within(menu).getByRole("menuitem", { name: "Deactivate" }));

    const dialog = await screen.findByRole("dialog", { name: "Deactivate Stationery?" });
    await user.click(within(dialog).getByRole("button", { name: "Deactivate" }));

    expect(
      await within(dialog).findByText(
        "This category has 4 active products. Move them to another category first.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "View products" })).toHaveAttribute(
      "href",
      "/inventory?category=cat-stationery",
    );
    expect(within(dialog).getByRole("button", { name: "Deactivate" })).toBeDisabled();
  });

  it("reactivates an inactive category without a confirmation dialog", async () => {
    let categories = [VINTAGE];
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => HttpResponse.json({ data: categories })),
      http.post(`${CATEGORIES_URL}/:id/reactivate`, () => {
        const active = { ...VINTAGE, is_active: true };
        categories = [active];
        return HttpResponse.json({ data: active });
      }),
    );

    renderPage();
    const { user, menu } = await openRowMenu("Vintage");
    await user.click(within(menu).getByRole("menuitem", { name: "Reactivate" }));

    expect(await screen.findByText("Category reactivated")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await waitFor(() => {
      const table = screen.getByRole("table", { name: "Categories" });
      expect(within(table).getByText("Active")).toBeInTheDocument();
    });
  });
});

describe("category keyboard and focus", () => {
  it("opens the form from the keyboard, traps focus and cancels with Escape", async () => {
    let postCalls = 0;
    mockProfile();
    server.use(
      http.get(CATEGORIES_URL, () => HttpResponse.json({ data: [ACCESSORIES] })),
      http.post(CATEGORIES_URL, () => {
        postCalls += 1;
        return HttpResponse.json({ data: ACCESSORIES }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("table", { name: "Categories" });

    const addButton = screen.getByRole("button", { name: "Add category" });
    await user.tab();
    expect(addButton).toHaveFocus();

    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Add category" });
    const name = within(dialog).getByRole("textbox", { name: /^Name/ });
    await waitFor(() => expect(name).toHaveFocus());

    for (let step = 0; step < 5; step += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(addButton).toHaveFocus());
    expect(postCalls).toBe(0);
  });
});

describe("categories role boundary", () => {
  it("sends Staff direct access to /unauthorized without loading categories", async () => {
    const staff = createTestProfile({
      role: "staff",
      full_name: "Asha Staff",
      email: "asha@retrochibi.test",
    });
    const categoriesRequest = vi.fn();
    mockProfile(staff);
    server.use(
      http.get(CATEGORIES_URL, ({ request }) => {
        categoriesRequest(request.url);
        return HttpResponse.json({ data: [ACCESSORIES] });
      }),
    );

    const fake = createFakeSupabase(createTestSession());
    renderWithAuth(
      <OwnerGuard>
        <CategoriesPage />
      </OwnerGuard>,
      { client: fake.client },
    );

    expect(await screen.findByText("Access denied")).toBeInTheDocument();
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/unauthorized"));
    expect(screen.queryByRole("heading", { name: "Categories" })).not.toBeInTheDocument();
    expect(categoriesRequest).not.toHaveBeenCalled();
  });

  it("keeps Categories out of Staff navigation and in Owner navigation", () => {
    expect(navItemsForRole("staff").some((item) => item.href === "/categories")).toBe(false);
    expect(navItemsForRole("owner").some((item) => item.href === "/categories")).toBe(true);
  });
});
