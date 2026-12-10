import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select } from "./select";

const items = [
  { label: "All categories", value: "all" },
  { label: "Pins", value: "pins" },
  { label: "Bags", value: "bags" },
  { label: "Archived", value: "archived", disabled: true },
];

describe("Select", () => {
  it("is labelled and selects an option from the keyboard", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    render(<Select items={items} label="Category" onValueChange={onValueChange} />);

    const trigger = screen.getByRole("combobox", { name: "Category" });
    await user.click(trigger);

    expect(await screen.findByRole("option", { name: "All categories" })).toBeInTheDocument();

    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Enter}");

    expect(onValueChange).toHaveBeenCalledWith("pins");
  });

  it("selects an option with the pointer and shows the value", async () => {
    const user = userEvent.setup();

    render(<Select items={items} label="Category" />);

    await user.click(screen.getByRole("combobox", { name: "Category" }));
    await user.click(await screen.findByRole("option", { name: "Bags" }));

    expect(screen.getByRole("combobox", { name: "Category" })).toHaveTextContent("Bags");
  });

  it("exposes hint and error associations", () => {
    render(<Select error="Choose a payment method." items={items} label="Payment method" />);

    const trigger = screen.getByRole("combobox", { name: "Payment method" });
    const error = screen.getByRole("alert");

    expect(trigger).toHaveAttribute("aria-invalid", "true");
    expect(trigger.getAttribute("aria-describedby")).toContain(error.id);
  });

  it("does not open when disabled", async () => {
    const user = userEvent.setup();

    render(<Select disabled items={items} label="Category" />);

    const trigger = screen.getByRole("combobox", { name: "Category" });
    expect(trigger).toBeDisabled();

    await user.click(trigger);
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });
});
