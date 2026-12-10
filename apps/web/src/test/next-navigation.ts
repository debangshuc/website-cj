import { vi } from "vitest";

export const routerMock = {
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
};

/**
 * Tests that need an active navigation item or a specific deep link set these
 * before rendering. They are reset in each test file's `beforeEach`.
 */
export const navigationMockState: {
  pathname: string;
  searchParams: URLSearchParams;
} = {
  pathname: "/",
  searchParams: new URLSearchParams(),
};

export function useRouter() {
  return routerMock;
}

export function usePathname() {
  return navigationMockState.pathname;
}

export function useSearchParams() {
  return navigationMockState.searchParams;
}

export function useParams() {
  return {};
}

export function redirect(url: string) {
  routerMock.replace(url);
}

export function notFound() {
  throw new Error("NEXT_NOT_FOUND");
}
