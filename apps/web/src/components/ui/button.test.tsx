import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("renders a primary action and fires clicks", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(<Button onClick={onClick}>Save product</Button>);

    const button = screen.getByRole("button", { name: "Save product" });
    expect(button).toHaveAttribute("data-variant", "primary");
    expect(button).toHaveAttribute("type", "button");

    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("keeps the label and disables the control while loading", () => {
    render(
      <Button leadingIcon={<span data-testid="leading-icon" />} loading>
        Saving
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Saving" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("leading-icon")).not.toBeInTheDocument();
  });

  it("does not fire clicks when disabled", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <Button disabled onClick={onClick} variant="secondary">
        Disabled
      </Button>,
    );

    await user.click(screen.getByRole("button", { name: "Disabled" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("supports asChild for link-styled navigation", () => {
    render(
      <Button asChild variant="link">
        <a href="/design-system">Open design system</a>
      </Button>,
    );

    const link = screen.getByRole("link", { name: "Open design system" });
    expect(link).toHaveAttribute("href", "/design-system");
    expect(link).toHaveAttribute("data-variant", "link");
  });
});
