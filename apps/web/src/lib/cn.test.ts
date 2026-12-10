import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("cn", () => {
  it("keeps custom font-size utilities alongside text colours", () => {
    expect(cn("text-white", "text-body")).toBe("text-white text-body");
    expect(cn("text-helper", "text-ochre-700")).toBe("text-helper text-ochre-700");
    expect(cn("text-caption", "text-ink-muted")).toBe("text-caption text-ink-muted");
  });

  it("still resolves conflicting utilities in the same group", () => {
    expect(cn("px-4", "px-6")).toBe("px-6");
    expect(cn("text-body", "text-small")).toBe("text-small");
    expect(cn("text-ink", "text-ink-muted")).toBe("text-ink-muted");
  });

  it("ignores falsy values", () => {
    expect(cn("p-4", false, undefined, null, "text-ink")).toBe("p-4 text-ink");
  });
});
