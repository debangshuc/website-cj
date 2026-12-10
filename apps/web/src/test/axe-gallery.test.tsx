import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { DesignSystemGallery } from "@/app/design-system/design-system-gallery";

/*
 * jsdom has no layout engine, so axe's colour-contrast rule cannot run here.
 * Contrast was reviewed against the token table in the design spec; every
 * other WCAG A/AA rule runs in this test.
 */
async function runAxe(container: HTMLElement) {
  return axe.run(container, {
    runOnly: {
      type: "tag",
      values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
    },
    rules: {
      "color-contrast": { enabled: false },
    },
  });
}

function seriousOrCritical(violations: Awaited<ReturnType<typeof runAxe>>["violations"]) {
  return violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => node.target.join(" ")),
    }));
}

describe("design-system accessibility", () => {
  it("has no serious or critical axe violations on the gallery", async () => {
    render(<DesignSystemGallery />);

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });

  it("has no serious or critical violations with the dialog open", async () => {
    const user = userEvent.setup();

    render(<DesignSystemGallery />);
    await user.click(screen.getByRole("button", { name: "Open confirm dialog" }));

    const results = await runAxe(document.body);

    expect(seriousOrCritical(results.violations)).toEqual([]);
  });
});
