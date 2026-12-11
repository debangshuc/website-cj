/**
 * Shared, typed API client for FastAPI.
 *
 * Responsibilities:
 * - attach the Supabase bearer token;
 * - send an `X-Request-ID` for support;
 * - unwrap the `{ "data": ... }` success envelope;
 * - map the standard error envelope to `ApiError`;
 * - retry exactly once after a 401 refresh, then end the session.
 */
export const DEFAULT_API_BASE_URL = "http://localhost:8000/api/v1";

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  return (configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL).replace(
    /\/+$/,
    "",
  );
}

export type SessionExpiredReason = "expired" | "inactive" | "profile-missing";

export interface SessionExpiredDetails {
  reason: SessionExpiredReason;
  requestId: string;
}

export interface ApiErrorShape {
  code?: unknown;
  message?: unknown;
  details?: unknown;
  request_id?: unknown;
}

interface ErrorEnvelope {
  error?: ApiErrorShape;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId: string;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    details?: unknown;
    requestId: string;
  }) {
    super(options.message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  getAccessToken?: () => Promise<string | null>;
  refreshAccessToken?: () => Promise<string | null>;
  onSessionExpired?: (details: SessionExpiredDetails) => void | Promise<void>;
  requestIdFactory?: () => string;
}

export interface ApiRequestOptions extends Omit<RequestInit, "body" | "headers"> {
  body?: unknown;
  headers?: HeadersInit;
  /** Set false when the caller wants to handle a dead session itself. */
  handleSessionExpiry?: boolean;
  requestId?: string;
  /**
   * Return the whole JSON body instead of unwrapping `data`. List endpoints
   * place `meta` and `summary` beside `data`, so inventory needs both.
   */
  returnEnvelope?: boolean;
}

const FALLBACK_MESSAGES: Record<number, string> = {
  401: "Your session has expired. Sign in again.",
  403: "You don't have access to this action.",
  404: "We couldn't find that item.",
  422: "Check the details and try again.",
  429: "Too many requests. Try again in a few minutes.",
  500: "Something went wrong on our side. Try again.",
  503: "The service is waking up. Try again in a moment.",
};

const NETWORK_MESSAGE = "Could not reach the server. Check your connection and try again.";

function createRequestId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isBodyInit(body: unknown): body is BodyInit {
  return (
    typeof body === "string" ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) ||
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer)
  );
}

function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
  return typeof value === "object" && value !== null && "error" in value;
}

function safeString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

async function toApiError(response: Response, requestId: string): Promise<ApiError> {
  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const envelope = isErrorEnvelope(payload) ? payload.error : undefined;
  const code = safeString(envelope?.code) ?? `HTTP_${response.status}`;
  const message =
    safeString(envelope?.message) ??
    FALLBACK_MESSAGES[response.status] ??
    "Something went wrong. Try again.";

  return new ApiError({
    status: response.status,
    code,
    message,
    details: envelope?.details,
    requestId:
      safeString(envelope?.request_id) ?? response.headers.get("x-request-id") ?? requestId,
  });
}

function joinUrl(baseUrl: string, path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const normalisedBase = baseUrl.replace(/\/+$/, "");
  const normalisedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalisedBase}${normalisedPath}`;
}

export interface ApiClient {
  request<T>(path: string, options?: ApiRequestOptions): Promise<T>;
}

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const requestIdFactory = options.requestIdFactory ?? createRequestId;

  async function accessToken(): Promise<string | null> {
    if (!options.getAccessToken) {
      return null;
    }

    try {
      return await options.getAccessToken();
    } catch {
      return null;
    }
  }

  async function refreshToken(): Promise<string | null> {
    if (!options.refreshAccessToken) {
      return null;
    }

    try {
      return await options.refreshAccessToken();
    } catch {
      return null;
    }
  }

  async function send(
    url: string,
    method: string,
    headers: Headers,
    body: BodyInit | undefined,
    token: string | null,
    signal: AbortSignal | null | undefined,
  ): Promise<Response> {
    const requestHeaders = new Headers(headers);

    if (token) {
      requestHeaders.set("Authorization", `Bearer ${token}`);
    }

    return fetchImpl(url, {
      method,
      headers: requestHeaders,
      body,
      signal: signal ?? undefined,
      cache: "no-store",
    });
  }

  async function request<T>(path: string, requestOptions: ApiRequestOptions = {}): Promise<T> {
    const {
      body,
      headers: rawHeaders,
      handleSessionExpiry = true,
      requestId: explicitRequestId,
      returnEnvelope = false,
      method = "GET",
      signal,
    } = requestOptions;

    const requestId = explicitRequestId ?? requestIdFactory();
    const url = joinUrl(baseUrl, path);
    const headers = new Headers(rawHeaders);

    if (!headers.has("Accept")) {
      headers.set("Accept", "application/json");
    }

    headers.set("X-Request-ID", requestId);

    let payload: BodyInit | undefined;

    if (body !== undefined && body !== null) {
      if (isBodyInit(body)) {
        payload = body;
      } else {
        payload = JSON.stringify(body);
        if (!headers.has("Content-Type")) {
          headers.set("Content-Type", "application/json");
        }
      }
    }

    const token = await accessToken();
    let response: Response;

    try {
      response = await send(url, method, headers, payload, token, signal);
    } catch {
      throw new ApiError({
        status: 0,
        code: "NETWORK_ERROR",
        message: NETWORK_MESSAGE,
        requestId,
      });
    }

    if (response.status === 401) {
      const refreshedToken = await refreshToken();

      if (refreshedToken) {
        try {
          response = await send(url, method, headers, payload, refreshedToken, signal);
        } catch {
          throw new ApiError({
            status: 0,
            code: "NETWORK_ERROR",
            message: NETWORK_MESSAGE,
            requestId,
          });
        }
      }

      if (response.status === 401) {
        if (handleSessionExpiry) {
          await options.onSessionExpired?.({ reason: "expired", requestId });
        }

        throw await toApiError(response, requestId);
      }
    }

    if (!response.ok) {
      const error = await toApiError(response, requestId);

      if (handleSessionExpiry && error.code === "ACCOUNT_INACTIVE") {
        await options.onSessionExpired?.({ reason: "inactive", requestId: error.requestId });
      }

      throw error;
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();

    if (text.length === 0) {
      return undefined as T;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ApiError({
        status: response.status,
        code: "INVALID_RESPONSE",
        message: "The server returned an unexpected response. Try again.",
        requestId,
      });
    }

    if (returnEnvelope) {
      return parsed as T;
    }

    if (typeof parsed === "object" && parsed !== null && "data" in parsed) {
      return (parsed as { data: T }).data;
    }

    return parsed as T;
  }

  return { request };
}
