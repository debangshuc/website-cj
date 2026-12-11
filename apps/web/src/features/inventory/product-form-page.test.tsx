import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { configure } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { OwnerGuard } from "@/features/auth/role-guard";
import { getApiBaseUrl } from "@/lib/api";
import type { AuthProfile } from "@/features/auth/types";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { TOTE, makeProduct } from "@/test/inventory-fixtures";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { ProductFormPage } from "./product-form-page";
import { compressProductImage } from "./image";
import type * as ImageModule from "./image";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));
vi.mock("./image", async (importOriginal) => {
  const actual = await importOriginal<typeof ImageModule>();
  return {
    ...actual,
    compressProductImage: vi.fn(),
  };
});

configure({ asyncUtilTimeout: 5_000 });

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const PRODUCTS_URL = `${API_BASE}/products`;
const CATEGORIES_URL = `${API_BASE}/categories`;
const SKU_URL = `${PRODUCTS_URL}/sku-suggestion`;

const COMPRESSED = new File([new Uint8Array(500 * 1024)], "photo.webp", {
  type: "image/webp",
});

function mockProfile(profile: AuthProfile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function mockCategories() {
  server.use(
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

async function chooseCategory(user: ReturnType<typeof userEvent.setup>, name = "Accessories") {
  await screen.findByText("Choose a category");
  await user.click(screen.getByRole("combobox", { name: /^Category/ }));
  await user.click(await screen.findByRole("option", { name }));
}

function renderForm(mode: "create" | "edit" = "create", productId?: string) {
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(
    <OwnerGuard>
      <ProductFormPage mode={mode} productId={productId} />
    </OwnerGuard>,
    { client: fake.client },
  );
}

beforeEach(() => {
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  navigationMockState.pathname = "/inventory/new";
  navigationMockState.searchParams = new URLSearchParams();
  window.localStorage.clear();
  vi.mocked(compressProductImage).mockImplementation(async () => COMPRESSED);
});

describe("product form — create", () => {
  it("creates a product with parsed prices, generated SKU and opening stock", async () => {
    let posted: unknown;
    const created = makeProduct({ name: "Chibi Tote Bag" });
    mockProfile();
    mockCategories();
    server.use(
      http.get(SKU_URL, () => HttpResponse.json({ data: { sku: "SKU-000127" } })),
      http.post(PRODUCTS_URL, async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({ data: created }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderForm();

    expect(await screen.findByRole("heading", { name: "Add product" })).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: /^Name/ }), "Chibi Tote Bag");
    await user.click(screen.getByRole("button", { name: "Generate SKU" }));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: /^SKU/ })).toHaveValue("SKU-000127"),
    );

    await chooseCategory(user);
    await user.type(screen.getByRole("textbox", { name: /^Description/ }), "Heavy cotton tote");
    await user.type(screen.getByRole("textbox", { name: /^Purchase price/ }), "180");
    await user.type(screen.getByRole("textbox", { name: /^Selling price/ }), "399.5");

    expect(screen.getByText(/Margin: 54\.9%/)).toBeInTheDocument();

    await user.tab();
    expect(screen.getByRole("textbox", { name: /^Selling price/ })).toHaveValue("399.50");

    await user.clear(screen.getByRole("textbox", { name: /^Opening stock/ }));
    await user.type(screen.getByRole("textbox", { name: /^Opening stock/ }), "10");
    await user.type(screen.getByRole("textbox", { name: /^Opening note/ }), "Opening count");

    await user.click(screen.getByRole("button", { name: "Create product" }));

    await waitFor(() => expect(posted).toBeDefined());
    expect(posted).toEqual({
      name: "Chibi Tote Bag",
      sku: "SKU-000127",
      description: "Heavy cotton tote",
      category_id: "cat-accessories",
      purchase_price_paise: 18000,
      selling_price_paise: 39950,
      low_stock_threshold: 5,
      opening_stock: 10,
      opening_note: "Opening count",
    });
    expect(routerMock.push).toHaveBeenCalledWith(`/inventory/${created.id}?created=1`);
  });

  it("validates required fields and focuses the first invalid input", async () => {
    let postCalls = 0;
    mockProfile();
    mockCategories();
    server.use(
      http.post(PRODUCTS_URL, () => {
        postCalls += 1;
        return HttpResponse.json({ data: TOTE }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderForm();

    await screen.findByText("Choose a category");
    await user.click(screen.getByRole("button", { name: "Create product" }));

    expect(screen.getByText("Enter a name between 2 and 120 characters.")).toBeInTheDocument();
    expect(screen.getByText("Enter or generate a SKU.")).toBeInTheDocument();
    expect(screen.getByText("Choose a category.")).toBeInTheDocument();
    expect(screen.getByText("Enter a purchase price.")).toBeInTheDocument();
    expect(screen.getByText("Enter a selling price.")).toBeInTheDocument();

    const purchasePrice = screen.getByRole("textbox", { name: /^Purchase price/ });
    const purchaseDescribedBy = purchasePrice.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(purchaseDescribedBy).toEqual(
      expect.arrayContaining(["product-margin-hint", "product-purchase-price-error"]),
    );

    const sellingPrice = screen.getByRole("textbox", { name: /^Selling price/ });
    const sellingDescribedBy = sellingPrice.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(sellingDescribedBy).toEqual(
      expect.arrayContaining(["product-margin-hint", "product-selling-price-error"]),
    );

    expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveFocus();
    expect(postCalls).toBe(0);
  });

  it("uses a page sheet on desktop and a sticky mobile action bar", async () => {
    mockProfile();
    mockCategories();
    renderForm();

    const heading = await screen.findByRole("heading", { name: "Add product" });
    const card = heading.closest("div.rounded-lg");
    expect(card).toHaveClass("lg:w-[var(--sheet-width)]", "lg:min-h-[calc(100dvh-8rem)]");

    const submit = screen.getByRole("button", { name: "Create product" });
    expect(submit.parentElement).toHaveClass("sticky", "bottom-0");
  });

  it("rejects more than two decimals and shows the below-cost warning", async () => {
    mockProfile();
    mockCategories();
    const user = userEvent.setup();
    renderForm();

    await screen.findByText("Choose a category");
    await user.type(screen.getByRole("textbox", { name: /^Purchase price/ }), "499");
    await user.type(screen.getByRole("textbox", { name: /^Selling price/ }), "399.99");

    expect(
      screen.getByText("Selling price is below purchase price. You will lose money on each sale."),
    ).toBeInTheDocument();

    await user.clear(screen.getByRole("textbox", { name: /^Selling price/ }));
    await user.type(screen.getByRole("textbox", { name: /^Selling price/ }), "399.999");

    await user.click(screen.getByRole("button", { name: "Create product" }));
    expect(screen.getByText("Use at most two decimal places.")).toBeInTheDocument();
  });

  it("keeps the form open with a duplicate-SKU field error", async () => {
    mockProfile();
    mockCategories();
    server.use(
      http.get(SKU_URL, () => HttpResponse.json({ data: { sku: "SKU-000001" } })),
      http.post(PRODUCTS_URL, () =>
        HttpResponse.json(
          {
            error: {
              code: "DUPLICATE_SKU",
              message: "This SKU is already used by another product.",
              request_id: "req-duplicate-sku",
            },
          },
          { status: 409 },
        ),
      ),
    );

    const user = userEvent.setup();
    renderForm();

    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "Chibi Tote Bag");
    await user.click(screen.getByRole("button", { name: "Generate SKU" }));
    await chooseCategory(user);
    await user.type(screen.getByRole("textbox", { name: /^Purchase price/ }), "180");
    await user.type(screen.getByRole("textbox", { name: /^Selling price/ }), "399");

    await user.click(screen.getByRole("button", { name: "Create product" }));

    expect(await screen.findByText("This SKU is already used. Try another.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /^SKU/ })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: /^SKU/ })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Add product" })).toBeInTheDocument();
  });

  it("uploads the compressed image after the product is created", async () => {
    let formData: FormData | null = null;
    const created = makeProduct({ name: "Chibi Tote Bag" });
    mockProfile();
    mockCategories();
    server.use(
      http.post(PRODUCTS_URL, () => HttpResponse.json({ data: created }, { status: 201 })),
      http.post(`${PRODUCTS_URL}/:id/image`, async ({ request }) => {
        formData = await request.formData();
        return HttpResponse.json({
          data: { ...created, image_url: "https://cdn.test/products/tote.webp" },
        });
      }),
    );

    const user = userEvent.setup();
    renderForm();

    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "Chibi Tote Bag");
    await user.type(screen.getByRole("textbox", { name: /^SKU/ }), "SKU-000127");
    await chooseCategory(user);
    await user.type(screen.getByRole("textbox", { name: /^Purchase price/ }), "180");
    await user.type(screen.getByRole("textbox", { name: /^Selling price/ }), "399");

    await user.upload(
      screen.getByLabelText("Image"),
      new File([new Uint8Array(3 * 1024 * 1024)], "photo.jpg", { type: "image/jpeg" }),
    );

    expect(await screen.findByText("photo.webp")).toBeInTheDocument();
    expect(screen.getByAltText("Preview of photo.webp")).toBeInTheDocument();
    expect(compressProductImage).toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Create product" }));

    await waitFor(() => expect(formData).not.toBeNull());
    const uploaded = (formData as FormData | null)?.get("file") as Blob | null;
    expect(uploaded).not.toBeNull();
    expect(uploaded?.type).toBe("image/webp");
    expect(uploaded?.size).toBe(COMPRESSED.size);
    await waitFor(() =>
      expect(routerMock.push).toHaveBeenCalledWith(`/inventory/${created.id}?created=1`),
    );
  });
});

describe("product form — edit", () => {
  it("submits the loaded values with the expected timestamp", async () => {
    let patched: unknown;
    mockProfile();
    mockCategories();
    server.use(
      http.get(`${PRODUCTS_URL}/${TOTE.id}`, () => HttpResponse.json({ data: TOTE })),
      http.patch(`${PRODUCTS_URL}/${TOTE.id}`, async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json({ data: { ...TOTE, name: "Chibi Tote Bag XL" } });
      }),
    );

    const user = userEvent.setup();
    renderForm("edit", TOTE.id);

    expect(await screen.findByRole("heading", { name: "Edit Chibi Tote Bag" })).toBeInTheDocument();
    const name = screen.getByRole("textbox", { name: /^Name/ });
    await waitFor(() => expect(name).toHaveValue("Chibi Tote Bag"));
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: /^Purchase price/ })).toHaveValue("180.00"),
    );
    expect(screen.getByRole("textbox", { name: /^Selling price/ })).toHaveValue("399.00");
    expect(screen.queryByRole("textbox", { name: /^Opening stock/ })).not.toBeInTheDocument();

    await user.clear(name);
    await user.type(name, "Chibi Tote Bag XL");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(patched).toBeDefined());
    expect(patched).toMatchObject({
      name: "Chibi Tote Bag XL",
      sku: TOTE.sku,
      category_id: "cat-accessories",
      purchase_price_paise: 18000,
      selling_price_paise: 39900,
      low_stock_threshold: 5,
      expected_updated_at: TOTE.updated_at,
    });
    expect(routerMock.push).toHaveBeenCalledWith(`/inventory/${TOTE.id}?updated=1`);
  });

  it("handles a 409 conflict with Reload latest and Overwrite", async () => {
    let patchCalls = 0;
    const latest = {
      ...TOTE,
      name: "Chibi Tote Bag",
      updated_at: "2026-12-11T11:30:00Z",
    };
    const patchBodies: unknown[] = [];
    mockProfile();
    mockCategories();
    server.use(
      http.get(`${PRODUCTS_URL}/${TOTE.id}`, () => HttpResponse.json({ data: latest })),
      http.patch(`${PRODUCTS_URL}/${TOTE.id}`, async ({ request }) => {
        patchCalls += 1;
        patchBodies.push(await request.json());

        if (patchCalls === 1) {
          return HttpResponse.json(
            {
              error: {
                code: "PRODUCT_MODIFIED",
                message: "This product changed since you opened it.",
                request_id: "req-conflict",
              },
            },
            { status: 409 },
          );
        }

        return HttpResponse.json({ data: latest });
      }),
    );

    const user = userEvent.setup();
    renderForm("edit", TOTE.id);

    const name = await screen.findByRole("textbox", { name: /^Name/ });
    await user.clear(name);
    await user.type(name, "Edited name");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    const dialog = await screen.findByRole("dialog", {
      name: "This product changed while you were editing",
    });
    expect(dialog).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Overwrite" }));

    await waitFor(() => expect(patchCalls).toBe(2));
    expect(patchBodies[1]).toMatchObject({
      name: "Edited name",
      expected_updated_at: latest.updated_at,
    });
    await waitFor(() =>
      expect(routerMock.push).toHaveBeenCalledWith(`/inventory/${TOTE.id}?updated=1`),
    );
  });

  it("uploads a replacement image immediately", async () => {
    let uploads = 0;
    const withImage = { ...TOTE, image_url: "https://cdn.test/products/tote.webp" };
    mockProfile();
    mockCategories();
    server.use(
      http.get(`${PRODUCTS_URL}/${TOTE.id}`, () => HttpResponse.json({ data: withImage })),
      http.post(`${PRODUCTS_URL}/${TOTE.id}/image`, () => {
        uploads += 1;
        return HttpResponse.json({
          data: { ...withImage, image_url: "https://cdn.test/products/tote-2.webp" },
        });
      }),
    );

    const user = userEvent.setup();
    renderForm("edit", TOTE.id);

    expect(await screen.findByAltText("Current product image")).toBeInTheDocument();
    await user.upload(
      screen.getByLabelText("Image"),
      new File([new Uint8Array(2 * 1024 * 1024)], "new.jpg", { type: "image/jpeg" }),
    );

    await waitFor(() => expect(uploads).toBe(1));
    expect(await screen.findByText("Image updated.")).toBeInTheDocument();
  });

  it("removes the current image", async () => {
    let deletes = 0;
    const withImage = { ...TOTE, image_url: "https://cdn.test/products/tote.webp" };
    mockProfile();
    mockCategories();
    server.use(
      http.get(`${PRODUCTS_URL}/${TOTE.id}`, () => HttpResponse.json({ data: withImage })),
      http.delete(`${PRODUCTS_URL}/${TOTE.id}/image`, () => {
        deletes += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    const user = userEvent.setup();
    renderForm("edit", TOTE.id);

    await screen.findByAltText("Current product image");
    await user.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(deletes).toBe(1));
    expect(await screen.findByText("Image removed.")).toBeInTheDocument();
  });
});

describe("product form — dirty guard and role boundary", () => {
  it("prompts before discarding changes and can keep editing", async () => {
    mockProfile();
    mockCategories();
    const user = userEvent.setup();
    renderForm();

    await user.type(await screen.findByRole("textbox", { name: /^Name/ }), "Draft tote");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    const dialog = await screen.findByRole("dialog", { name: "Discard changes?" });
    expect(within(dialog).getByText("Your edits will be lost.")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: /^Name/ })).toHaveValue("Draft tote");
    expect(routerMock.push).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(
      within(await screen.findByRole("dialog", { name: "Discard changes?" })).getByRole("button", {
        name: "Discard changes",
      }),
    );

    expect(routerMock.push).toHaveBeenCalledWith("/inventory");
  });

  it("sends Staff direct access to /unauthorized without rendering the form", async () => {
    mockProfile(
      createTestProfile({ role: "staff", full_name: "Asha Staff", email: "asha@retrochibi.test" }),
    );
    mockCategories();
    renderForm();

    expect(await screen.findByText("Access denied")).toBeInTheDocument();
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/unauthorized"));
    expect(screen.queryByRole("heading", { name: "Add product" })).not.toBeInTheDocument();
  });
});
