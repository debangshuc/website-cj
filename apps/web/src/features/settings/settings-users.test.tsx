import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getApiBaseUrl } from "@/lib/api";
import { createFakeSupabase, createTestProfile, createTestSession } from "@/test/fake-supabase";
import { server } from "@/test/msw/server";
import { navigationMockState, routerMock } from "@/test/next-navigation";
import { renderWithAuth } from "@/test/render-with-auth";
import { cloneSettings } from "@/test/settings-fixtures";
import { BASE_USERS, cloneUsers } from "@/test/users-fixtures";
import { SettingsPage } from "./settings-page";
import type { SettingsSnapshot } from "./types";
import { clearResendThrottle, type ManagedUser } from "./users";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("next/link", () => import("@/test/next-link"));

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;
const SETTINGS_URL = `${API_BASE}/settings`;
const USERS_URL = `${API_BASE}/users`;
const INVITE_URL = `${USERS_URL}/invite`;

let users: ManagedUser[];
let settings: SettingsSnapshot;

function mockProfile(profile = createTestProfile()) {
  server.use(http.get(ME_URL, () => HttpResponse.json({ data: profile })));
}

function serveSettings() {
  server.use(http.get(SETTINGS_URL, () => HttpResponse.json({ data: settings })));
}

function serveUsers() {
  server.use(http.get(USERS_URL, () => HttpResponse.json({ data: users })));
}

function errorResponse(status: number, code: string, message: string, requestId: string) {
  return HttpResponse.json({ error: { code, message, request_id: requestId } }, { status });
}

function renderUsersTab() {
  navigationMockState.pathname = "/settings";
  navigationMockState.searchParams = new URLSearchParams({ tab: "users" });
  const fake = createFakeSupabase(createTestSession());
  return renderWithAuth(<SettingsPage />, { client: fake.client });
}

async function usersTable() {
  await screen.findByRole("heading", { name: "Users" });
  return screen.findByTestId("users-table-view");
}

async function openRowMenu(name: string) {
  const table = await usersTable();
  const user = userEvent.setup();
  await user.click(within(table).getByRole("button", { name: `Actions for ${name}` }));
  return { user, menu: await screen.findByRole("menu") };
}

function tableRow(name: string): HTMLElement {
  const table = screen.getByTestId("users-table-view");
  const row = within(table).getByText(name).closest("tr");
  expect(row).not.toBeNull();
  return row as HTMLElement;
}

function patchUserHandler(onPatch?: (body: Record<string, unknown>) => void) {
  return http.patch(`${USERS_URL}/:id`, async ({ params, request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    onPatch?.(body);
    const id = String(params.id);
    const existing = users.find((user) => user.id === id)!;
    const updated: ManagedUser = {
      ...existing,
      ...body,
      status:
        body.is_active === false
          ? "inactive"
          : body.is_active === true
            ? "active"
            : existing.status,
    };
    users = users.map((user) => (user.id === id ? updated : user));
    return HttpResponse.json({ data: updated });
  });
}

beforeEach(() => {
  users = cloneUsers();
  settings = cloneSettings();
  routerMock.replace.mockReset();
  routerMock.push.mockReset();
  window.localStorage.clear();
  clearResendThrottle();
  mockProfile();
  serveSettings();
  serveUsers();
});

describe("users tab", () => {
  it("lists name, email, role, status, last seen and marks the current user", async () => {
    renderUsersTab();
    const table = await usersTable();

    expect(within(table).getByText("Retro Chibi Owner")).toBeInTheDocument();
    expect(within(table).getByText("owner@retrochibi.test")).toBeInTheDocument();
    expect(within(table).getByText("asha@retrochibi.test")).toBeInTheDocument();

    const ownerRow = tableRow("Retro Chibi Owner");
    expect(within(ownerRow).getByText("You")).toBeInTheDocument();
    expect(within(ownerRow).getByText("Owner")).toBeInTheDocument();
    expect(within(ownerRow).getByText("Active")).toBeInTheDocument();

    const invitedRow = tableRow("Ravi Invited");
    expect(within(invitedRow).getByText("Invited")).toBeInTheDocument();
    expect(within(invitedRow).getByText("Invited 08 Dec 2026")).toBeInTheDocument();
    expect(within(invitedRow).getByLabelText("Not seen yet")).toBeInTheDocument();

    const cards = screen.getByTestId("users-card-view");
    expect(within(cards).getAllByRole("listitem")).toHaveLength(users.length);
    expect(screen.queryByRole("textbox", { name: /password/i })).not.toBeInTheDocument();
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it("keeps the users tab working when the settings request fails", async () => {
    server.use(
      http.get(SETTINGS_URL, () =>
        errorResponse(500, "INTERNAL_ERROR", "Settings are unavailable.", "req-settings-users"),
      ),
    );

    renderUsersTab();
    await usersTable();

    expect(screen.queryByText("Couldn't load settings")).not.toBeInTheDocument();
    expect(within(await usersTable()).getByText("asha@retrochibi.test")).toBeInTheDocument();
  });

  it("keeps the responsive table and card structures", async () => {
    renderUsersTab();
    const table = await usersTable();
    const cards = screen.getByTestId("users-card-view");

    expect(table).toHaveClass("hidden", "md:block");
    expect(cards).toHaveClass("md:hidden");
    expect(within(cards).getByText("Asha Staff")).toBeInTheDocument();
  });

  it("opens the invite dialog from the keyboard and restores focus on close", async () => {
    const user = userEvent.setup();
    renderUsersTab();
    await usersTable();

    const trigger = screen.getByRole("button", { name: "Invite user" });
    trigger.focus();
    expect(trigger).toHaveFocus();

    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Invite user" });
    await waitFor(() =>
      expect(within(dialog).getByRole("textbox", { name: /^Full name/ })).toHaveFocus(),
    );

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe("invite user", () => {
  it("invites a user, shows the invited row and sends no password", async () => {
    let posted: unknown;
    server.use(
      http.post(INVITE_URL, async ({ request }) => {
        posted = await request.json();
        const created: ManagedUser = {
          id: "user-new",
          email: "new@retrochibi.test",
          full_name: "New Person",
          role: "owner",
          status: "invited",
          created_at: "2026-12-11T10:00:00Z",
          last_seen_at: null,
        };
        users = [...users, created];
        return HttpResponse.json({ data: created }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderUsersTab();
    await usersTable();

    await user.click(screen.getByRole("button", { name: "Invite user" }));
    const dialog = await screen.findByRole("dialog", { name: "Invite user" });
    expect(
      within(dialog).getByText(/They will receive an email to set a password/),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/password/i)).not.toBeInTheDocument();

    await user.type(within(dialog).getByRole("textbox", { name: /^Full name/ }), "New Person");
    await user.type(within(dialog).getByRole("textbox", { name: /^Email/ }), "New@Test.com");
    await user.click(within(dialog).getByRole("combobox", { name: /^Role/ }));
    await user.click(await screen.findByRole("option", { name: "Owner" }));
    await user.click(within(dialog).getByRole("button", { name: "Send invite" }));

    expect(await screen.findByText("Invite sent")).toBeInTheDocument();
    expect(posted).toEqual({
      email: "new@test.com",
      full_name: "New Person",
      role: "owner",
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const invitedRow = tableRow("New Person");
    expect(within(invitedRow).getByText("Invited")).toBeInTheDocument();
    expect(within(invitedRow).getByText("Invited 11 Dec 2026")).toBeInTheDocument();
  });

  it("shows the duplicate-email message and keeps the dialog open", async () => {
    const postCalls = vi.fn();
    server.use(
      http.post(INVITE_URL, () => {
        postCalls();
        return errorResponse(
          409,
          "USER_EXISTS",
          "An account with this email already exists.",
          "req-user-exists",
        );
      }),
    );

    const user = userEvent.setup();
    renderUsersTab();
    await usersTable();

    await user.click(screen.getByRole("button", { name: "Invite user" }));
    const dialog = await screen.findByRole("dialog", { name: "Invite user" });
    await user.type(within(dialog).getByRole("textbox", { name: /^Full name/ }), "Second Owner");
    await user.type(
      within(dialog).getByRole("textbox", { name: /^Email/ }),
      "second@retrochibi.test",
    );
    await user.click(within(dialog).getByRole("button", { name: "Send invite" }));

    expect(
      await within(dialog).findByText("A user with this email already exists."),
    ).toBeInTheDocument();
    expect(postCalls).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Invite user" })).toBeInTheDocument();
  });

  it("validates the fields before calling the API", async () => {
    const postCalls = vi.fn();
    server.use(http.post(INVITE_URL, () => postCalls()));

    const user = userEvent.setup();
    renderUsersTab();
    await usersTable();

    await user.click(screen.getByRole("button", { name: "Invite user" }));
    const dialog = await screen.findByRole("dialog", { name: "Invite user" });
    await user.click(within(dialog).getByRole("button", { name: "Send invite" }));

    expect(
      within(dialog).getByText("Enter a full name between 2 and 120 characters."),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Enter an email address.")).toBeInTheDocument();
    expect(postCalls).not.toHaveBeenCalled();
  });
});

describe("role changes", () => {
  it("promotes a staff user after confirmation", async () => {
    let body: Record<string, unknown> | null = null;
    server.use(patchUserHandler((patched) => (body = patched)));

    const { user, menu } = await (async () => {
      renderUsersTab();
      return openRowMenu("Asha Staff");
    })();
    await user.click(within(menu).getByRole("menuitem", { name: "Make owner" }));

    const dialog = await screen.findByRole("dialog", { name: "Make Asha Staff an Owner?" });
    expect(within(dialog).getByText(/Owners can see financials/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Make owner" }));

    expect(await screen.findByText("Asha Staff is now an Owner")).toBeInTheDocument();
    expect(body).toEqual({ role: "owner" });
    await waitFor(() => {
      expect(within(tableRow("Asha Staff")).getByText("Owner")).toBeInTheDocument();
    });
  });

  it("explains a last-owner conflict without closing the dialog", async () => {
    users = cloneUsers([
      ...BASE_USERS,
      {
        id: "user-owner-2",
        email: "second@retrochibi.test",
        full_name: "Second Owner",
        role: "owner",
        status: "active",
        created_at: "2026-02-01T09:00:00Z",
        last_seen_at: "2026-12-09T09:00:00Z",
      },
    ]);
    server.use(
      http.patch(`${USERS_URL}/:id`, () =>
        errorResponse(
          409,
          "LAST_OWNER",
          "At least one active Owner must remain.",
          "req-last-owner",
        ),
      ),
    );

    const { user, menu } = await (async () => {
      renderUsersTab();
      return openRowMenu("Second Owner");
    })();
    await user.click(within(menu).getByRole("menuitem", { name: "Make staff" }));
    const dialog = await screen.findByRole("dialog", { name: "Change Second Owner to Staff?" });
    await user.click(within(dialog).getByRole("button", { name: "Make staff" }));

    expect(
      await within(dialog).findByText("At least one active Owner must remain."),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Request ID: req-last-owner/)).toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Change Second Owner to Staff?" }),
    ).toBeInTheDocument();
  });

  it("prevents changing or deactivating the current user in the row menu", async () => {
    const { menu } = await (async () => {
      renderUsersTab();
      return openRowMenu("Retro Chibi Owner");
    })();

    const roleItem = within(menu).getByRole("menuitem", {
      name: "Change role — not available for you",
    });
    const deactivateItem = within(menu).getByRole("menuitem", {
      name: "Deactivate — not available for you",
    });

    expect(roleItem).toHaveAttribute("data-disabled");
    expect(deactivateItem).toHaveAttribute("data-disabled");
    expect(within(menu).queryByRole("menuitem", { name: "Make staff" })).not.toBeInTheDocument();
  });
});

describe("deactivate and reactivate", () => {
  it("deactivates a staff user with the consequence explained", async () => {
    let body: Record<string, unknown> | null = null;
    server.use(patchUserHandler((patched) => (body = patched)));

    const { user, menu } = await (async () => {
      renderUsersTab();
      return openRowMenu("Asha Staff");
    })();
    await user.click(within(menu).getByRole("menuitem", { name: "Deactivate" }));

    const dialog = await screen.findByRole("dialog", { name: "Deactivate Asha Staff?" });
    expect(
      within(dialog).getByText(
        "They will be signed out and cannot sign in until reactivated. Their sales and activity history will be kept.",
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Deactivate" }));

    expect(await screen.findByText("User deactivated")).toBeInTheDocument();
    expect(body).toEqual({ is_active: false });
    await waitFor(() => {
      expect(within(tableRow("Asha Staff")).getByText("Inactive")).toBeInTheDocument();
    });
  });

  it("reactivates an inactive user after confirmation", async () => {
    let body: Record<string, unknown> | null = null;
    server.use(patchUserHandler((patched) => (body = patched)));

    const { user, menu } = await (async () => {
      renderUsersTab();
      return openRowMenu("Mira Inactive");
    })();
    await user.click(within(menu).getByRole("menuitem", { name: "Reactivate" }));

    const dialog = await screen.findByRole("dialog", { name: "Reactivate Mira Inactive?" });
    expect(within(dialog).getByText(/will be able to sign in again as Staff/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Reactivate" }));

    expect(await screen.findByText("User reactivated")).toBeInTheDocument();
    expect(body).toEqual({ is_active: true });
    await waitFor(() => {
      expect(within(tableRow("Mira Inactive")).getByText("Active")).toBeInTheDocument();
    });
  });
});

describe("resend invite", () => {
  it("resends only for invited users and throttles for 60 seconds", async () => {
    let resendCalls = 0;
    server.use(
      http.post(`${USERS_URL}/:id/resend-invite`, ({ params }) => {
        resendCalls += 1;
        const existing = users.find((user) => user.id === params.id)!;
        return HttpResponse.json({ data: existing });
      }),
    );

    const first = await (async () => {
      renderUsersTab();
      return openRowMenu("Ravi Invited");
    })();
    expect(
      within(first.menu).queryByRole("menuitem", { name: "Resend invite" }),
    ).toBeInTheDocument();

    await first.user.click(within(first.menu).getByRole("menuitem", { name: "Resend invite" }));

    expect(await screen.findByText("Invite resent")).toBeInTheDocument();
    expect(resendCalls).toBe(1);
    expect(
      await within(tableRow("Ravi Invited")).findByText("Resend available in 60s"),
    ).toBeInTheDocument();

    const staffMenu = await (async () => {
      const table = await usersTable();
      const user = userEvent.setup();
      await user.click(within(table).getByRole("button", { name: "Actions for Asha Staff" }));
      return { user, menu: await screen.findByRole("menu") };
    })();
    expect(
      within(staffMenu.menu).queryByRole("menuitem", { name: "Resend invite" }),
    ).not.toBeInTheDocument();
    await staffMenu.user.keyboard("{Escape}");

    const second = await openRowMenu("Ravi Invited");
    const throttled = within(second.menu).getByRole("menuitem", {
      name: "Resend invite (60s)",
    });
    expect(throttled).toHaveAttribute("data-disabled");
  });
});

describe("search and states", () => {
  function manyUsers() {
    return cloneUsers([
      ...BASE_USERS,
      {
        id: "user-extra-1",
        email: "dev@retrochibi.test",
        full_name: "Dev Extra",
        role: "staff",
        status: "active",
        created_at: "2026-04-01T09:00:00Z",
        last_seen_at: "2026-12-11T08:00:00Z",
      },
      {
        id: "user-extra-2",
        email: "sam@retrochibi.test",
        full_name: "Sam Extra",
        role: "staff",
        status: "active",
        created_at: "2026-04-02T09:00:00Z",
        last_seen_at: null,
      },
    ]);
  }

  it("searches by name or email and clears the result", async () => {
    users = manyUsers();
    const user = userEvent.setup();
    renderUsersTab();
    const table = await usersTable();

    const search = screen.getByRole("searchbox", { name: "Search users" });
    await user.type(search, "mira");

    await waitFor(() => {
      expect(within(table).queryByText("Asha Staff")).not.toBeInTheDocument();
      expect(within(table).getByText("Mira Inactive")).toBeInTheDocument();
    });

    await user.clear(search);
    await user.type(search, "zzz");
    const noResults = await screen.findByTestId("users-no-results");
    expect(within(noResults).getByText("No users match “zzz”")).toBeInTheDocument();

    await user.click(within(noResults).getByRole("button", { name: "Clear search" }));
    const restored = await screen.findByTestId("users-table-view");
    await waitFor(() => expect(within(restored).getByText("Asha Staff")).toBeInTheDocument());
  });

  it("shows the loading skeleton and the cold-start hint", async () => {
    let resolveUsers: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      resolveUsers = resolve;
    });
    server.use(http.get(USERS_URL, () => pending));

    renderUsersTab();

    expect(screen.getByTestId("users-loading")).toBeInTheDocument();
    expect(
      await screen.findByText(/Waking up the server/, {}, { timeout: 5000 }),
    ).toBeInTheDocument();

    resolveUsers(HttpResponse.json({ data: users }));
    await usersTable();
  });

  it("shows a retryable error with the request ID", async () => {
    let calls = 0;
    server.use(
      http.get(USERS_URL, () => {
        calls += 1;
        return calls === 1
          ? errorResponse(
              500,
              "INTERNAL_ERROR",
              "The users service is unavailable.",
              "req-users-500",
            )
          : HttpResponse.json({ data: users });
      }),
    );

    const user = userEvent.setup();
    renderUsersTab();

    expect(await screen.findByText("Couldn't load users")).toBeInTheDocument();
    expect(screen.getByText("The users service is unavailable.")).toBeInTheDocument();
    expect(screen.getByText("req-users-500")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await usersTable();
  });

  it("shows an empty state that opens the invite dialog", async () => {
    users = [];
    const user = userEvent.setup();
    renderUsersTab();

    expect(await screen.findByText("No users yet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Invite your first user" }));
    expect(await screen.findByRole("dialog", { name: "Invite user" })).toBeInTheDocument();
  });
});
