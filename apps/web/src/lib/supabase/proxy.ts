import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { buildLoginPath, sanitizeReturnTo } from "@/lib/auth/return-to";
import { getSupabasePublicConfig, isSupabaseConfigured } from "./config";

const AUTH_PATHS = ["/login", "/forgot-password", "/reset-password", "/invite"];

function matchesPath(pathname: string, candidate: string): boolean {
  return pathname === candidate || pathname.startsWith(`${candidate}/`);
}

export function isAuthPath(pathname: string): boolean {
  return AUTH_PATHS.some((path) => matchesPath(pathname, path));
}

/**
 * Routes that do not require a valid session. The design-system gallery is
 * development/visual-QA only; it is protected here as well as disabled in a
 * production build, so it is never exposed signed-out.
 */
export function isProtectedPath(pathname: string): boolean {
  if (pathname.startsWith("/_next") || pathname.startsWith("/brand/")) {
    return false;
  }

  if (pathname === "/favicon.ico") {
    return false;
  }

  return !isAuthPath(pathname);
}

const CACHE_HEADERS = ["cache-control", "expires", "pragma"] as const;

function redirectWithCookies(url: URL, response: NextResponse): NextResponse {
  const redirect = NextResponse.redirect(url);

  response.cookies.getAll().forEach((cookie) => {
    redirect.cookies.set(cookie);
  });

  for (const header of CACHE_HEADERS) {
    const value = response.headers.get(header);
    if (value) {
      redirect.headers.set(header, value);
    }
  }

  return redirect;
}

/**
 * Refreshes the Supabase session cookie before a request is rendered and
 * protects application routes. Next.js 16 renamed `middleware` to `proxy`; the
 * behaviour is the same and this helper keeps the Supabase-specific logic out
 * of the route boundary file.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  // Local builds and tests may run without credentials. Fail open here so the
  // auth screens can explain the configuration problem instead of every route
  // returning a proxy error; production deployments must set the variables.
  if (!isSupabaseConfigured()) {
    return response;
  }

  const { url, anonKey } = getSupabasePublicConfig();

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({ request });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  let isAuthenticated = false;

  try {
    const { data, error } = await supabase.auth.getClaims();
    isAuthenticated = !error && Boolean(data?.claims);
  } catch {
    // A Supabase outage should not make the app unreachable. The API still
    // verifies every bearer token, and the client guard handles session errors.
    return response;
  }

  const pathname = request.nextUrl.pathname;

  if (!isAuthenticated && isProtectedPath(pathname)) {
    const returnTo = sanitizeReturnTo(`${pathname}${request.nextUrl.search}`);
    const loginUrl = new URL(buildLoginPath(returnTo), request.url);
    return redirectWithCookies(loginUrl, response);
  }

  if (isAuthenticated && pathname === "/login") {
    const homeUrl = new URL("/", request.url);
    return redirectWithCookies(homeUrl, response);
  }

  return response;
}
