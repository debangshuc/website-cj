const INTERNAL_ORIGIN = "https://retro-chibi.invalid";
const FALLBACK_PATH = "/";

/**
 * Returns a local path that is safe to navigate to after authentication.
 *
 * Only same-origin absolute paths are accepted. Protocol-relative URLs
 * (`//evil.example`), backslash tricks, control characters and absolute URLs
 * fall back to the supplied fallback. This is used by the proxy and by the
 * login screen so an attacker cannot turn `returnTo` into an open redirect.
 */
export function sanitizeReturnTo(
  value: string | null | undefined,
  fallback = FALLBACK_PATH,
): string {
  if (typeof value !== "string") {
    return fallback;
  }

  const candidate = value.trim();

  if (
    candidate.length === 0 ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.startsWith("/\\") ||
    candidate.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(candidate)
  ) {
    return fallback;
  }

  try {
    const url = new URL(candidate, INTERNAL_ORIGIN);

    if (url.origin !== INTERNAL_ORIGIN) {
      return fallback;
    }

    // `new URL` normalises a path such as `/%2F%2Fevil.example` without changing
    // the origin, so reject decoded protocol-relative or backslash paths too.
    const decodedPath = decodeURIComponent(url.pathname);

    if (
      url.pathname.startsWith("//") ||
      decodedPath.startsWith("//") ||
      decodedPath.includes("\\")
    ) {
      return fallback;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * Builds the login URL for a signed-out visitor, preserving a validated
 * internal destination. The fallback is omitted so `/login` stays clean.
 */
export function buildLoginPath(returnTo?: string | null, reason?: string | null): string {
  const params = new URLSearchParams();
  const safeReturnTo = sanitizeReturnTo(returnTo, FALLBACK_PATH);

  if (safeReturnTo !== FALLBACK_PATH) {
    params.set("returnTo", safeReturnTo);
  }

  if (reason) {
    params.set("reason", reason);
  }

  const query = params.toString();
  return query.length > 0 ? `/login?${query}` : "/login";
}
