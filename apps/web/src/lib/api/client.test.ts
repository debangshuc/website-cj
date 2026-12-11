import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "@/test/msw/server";
import { ApiError, createApiClient, getApiBaseUrl } from "./client";

const API_BASE = getApiBaseUrl();
const ME_URL = `${API_BASE}/me`;

function errorResponse(code: string, status: number, message: string) {
  return HttpResponse.json(
    {
      error: {
        code,
        message,
        details: { reason: "test" },
        request_id: "server-request-id",
      },
    },
    { status },
  );
}

describe("createApiClient", () => {
  it("sends the bearer token and request id, then unwraps data", async () => {
    let authorization: string | null = null;
    let requestId: string | null = null;

    server.use(
      http.get(ME_URL, ({ request }) => {
        authorization = request.headers.get("authorization");
        requestId = request.headers.get("x-request-id");
        return HttpResponse.json({ data: { id: "profile-1" } });
      }),
    );

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "access-token-1",
      requestIdFactory: () => "request-1",
    });

    await expect(client.request("/me")).resolves.toEqual({ id: "profile-1" });
    expect(authorization).toBe("Bearer access-token-1");
    expect(requestId).toBe("request-1");
  });

  it("maps the standard error envelope and request id", async () => {
    server.use(
      http.get(ME_URL, () =>
        errorResponse("FORBIDDEN", 403, "You don't have access to this action."),
      ),
    );

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "access-token-1",
      requestIdFactory: () => "request-1",
    });

    await expect(client.request("/me")).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      code: "FORBIDDEN",
      message: "You don't have access to this action.",
      requestId: "server-request-id",
    });
  });

  it("refreshes exactly once after a 401 and retries with the new token", async () => {
    const seenTokens: Array<string | null> = [];
    let refreshCount = 0;

    server.use(
      http.get(ME_URL, ({ request }) => {
        const token = request.headers.get("authorization");
        seenTokens.push(token);

        if (token === "Bearer expired-token") {
          return errorResponse("TOKEN_EXPIRED", 401, "Expired");
        }

        return HttpResponse.json({ data: { id: "profile-1" } });
      }),
    );

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "expired-token",
      refreshAccessToken: async () => {
        refreshCount += 1;
        return "refreshed-token";
      },
    });

    await expect(client.request("/me")).resolves.toEqual({ id: "profile-1" });
    expect(refreshCount).toBe(1);
    expect(seenTokens).toEqual(["Bearer expired-token", "Bearer refreshed-token"]);
  });

  it("signs out after one failed refresh instead of looping", async () => {
    let refreshCount = 0;
    let attempts = 0;
    const onSessionExpired = vi.fn(async () => {});

    server.use(
      http.get(ME_URL, () => {
        attempts += 1;
        return errorResponse("TOKEN_EXPIRED", 401, "Expired");
      }),
    );

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "expired-token",
      refreshAccessToken: async () => {
        refreshCount += 1;
        return null;
      },
      onSessionExpired,
    });

    await expect(client.request("/me")).rejects.toBeInstanceOf(ApiError);
    expect(refreshCount).toBe(1);
    expect(attempts).toBe(1);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    expect(onSessionExpired).toHaveBeenCalledWith({
      reason: "expired",
      requestId: expect.any(String),
    });
  });

  it("ends the session when the retried request is rejected again", async () => {
    let refreshCount = 0;
    let attempts = 0;
    const onSessionExpired = vi.fn(async () => {});

    server.use(
      http.get(ME_URL, () => {
        attempts += 1;
        return errorResponse("TOKEN_INVALID", 401, "Invalid");
      }),
    );

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "expired-token",
      refreshAccessToken: async () => {
        refreshCount += 1;
        return "still-bad-token";
      },
      onSessionExpired,
    });

    await expect(client.request("/me")).rejects.toMatchObject({ code: "TOKEN_INVALID" });
    expect(refreshCount).toBe(1);
    expect(attempts).toBe(2);
    expect(onSessionExpired).toHaveBeenCalledWith(expect.objectContaining({ reason: "expired" }));
  });

  it("signs out when the profile is inactive", async () => {
    const onSessionExpired = vi.fn(async () => {});

    server.use(http.get(ME_URL, () => errorResponse("ACCOUNT_INACTIVE", 403, "Account inactive")));

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "access-token-1",
      onSessionExpired,
    });

    await expect(client.request("/me")).rejects.toMatchObject({
      code: "ACCOUNT_INACTIVE",
      status: 403,
    });
    expect(onSessionExpired).toHaveBeenCalledWith(expect.objectContaining({ reason: "inactive" }));
  });

  it("does not end the session when the caller opts out", async () => {
    const onSessionExpired = vi.fn(async () => {});

    server.use(http.get(ME_URL, () => errorResponse("ACCOUNT_INACTIVE", 403, "Account inactive")));

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "access-token-1",
      onSessionExpired,
    });

    await expect(client.request("/me", { handleSessionExpiry: false })).rejects.toMatchObject({
      code: "ACCOUNT_INACTIVE",
    });
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("returns undefined for a 204 response", async () => {
    server.use(http.delete(`${API_BASE}/me`, () => new HttpResponse(null, { status: 204 })));

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "access-token-1",
    });

    await expect(client.request("/me", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("can return the full envelope for list endpoints", async () => {
    const envelope = {
      data: [{ id: "product-1" }],
      meta: { page: 1, page_size: 25, total: 1, total_pages: 1 },
      summary: { total_products: 1, low_stock: 0, out_of_stock: 0 },
    };

    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.json(envelope)));

    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "access-token-1",
    });

    await expect(client.request("/products", { returnEnvelope: true })).resolves.toEqual(envelope);
    await expect(client.request("/products")).resolves.toEqual(envelope.data);
  });

  it("wraps a network failure in the standard error shape", async () => {
    const client = createApiClient({
      baseUrl: API_BASE,
      getAccessToken: async () => "access-token-1",
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    });

    await expect(client.request("/me")).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });
});
