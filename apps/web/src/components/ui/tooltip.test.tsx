import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Tooltip } from "./tooltip";

describe("Tooltip", () => {
  it("opens on hover and dismisses with Escape", async () => {
    const user = userEvent.setup();

    render(
      <Tooltip content="More information" delayDuration={0}>
        <button aria-label="More information" type="button">
          <span aria-hidden="true">i</span>
        </button>
      </Tooltip>,
    );

    await user.hover(screen.getByRole("button", { name: "More information" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("More information");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });

  it("opens on keyboard focus and dismisses with Escape", async () => {
    const user = userEvent.setup();

    render(
      <Tooltip content="Only visible on hover or focus" delayDuration={0}>
        <button aria-label="Tooltip target" type="button">
          i
        </button>
      </Tooltip>,
    );

    await user.tab();
    const trigger = screen.getByRole("button", { name: "Tooltip target" });
    expect(trigger).toHaveFocus();

    expect(await screen.findByRole("tooltip")).toHaveTextContent("Only visible on hover or focus");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).not.toBeInTheDocument());
  });
});
