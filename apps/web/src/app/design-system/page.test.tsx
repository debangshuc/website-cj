import { afterEach, describe, expect, it, vi } from "vitest";
import { isDesignSystemEnabled } from "@/lib/design-system";
import DesignSystemPage from "./page";

vi.mock("next/navigation", () => import("@/test/next-navigation"));
vi.mock("./design-system-gallery", () => ({
  DesignSystemGallery: () => <div>Design system gallery</div>,
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("design-system gate", () => {
  it("is disabled only in production", () => {
    expect(isDesignSystemEnabled("production")).toBe(false);
    expect(isDesignSystemEnabled("development")).toBe(true);
    expect(isDesignSystemEnabled("test")).toBe(true);
  });

  it("resolves to the 404 page in a production build", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(() => DesignSystemPage()).toThrow("NEXT_NOT_FOUND");
  });

  it("renders the gallery outside production", () => {
    expect(DesignSystemPage()).toBeTruthy();
  });
});
