import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { QuantityStepper } from "./quantity-stepper";

describe("QuantityStepper", () => {
  it("increments and decrements within bounds", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<QuantityStepper label="Quantity" max={3} onChange={onChange} value={2} />);

    const input = screen.getByLabelText("Quantity");
    expect(input).toHaveValue("2");

    await user.click(screen.getByRole("button", { name: "Increase quantity" }));
    expect(onChange).toHaveBeenLastCalledWith(3);

    await user.click(screen.getByRole("button", { name: "Decrease quantity" }));
    expect(onChange).toHaveBeenLastCalledWith(1);
  });

  it("disables buttons at the min and max", () => {
    const { rerender } = render(<QuantityStepper label="Quantity" max={5} min={1} value={1} />);

    expect(screen.getByRole("button", { name: "Decrease quantity" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Increase quantity" })).toBeEnabled();

    rerender(<QuantityStepper label="Quantity" max={5} min={1} value={5} />);

    expect(screen.getByRole("button", { name: "Decrease quantity" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Increase quantity" })).toBeDisabled();
  });

  it("accepts direct typing and clamps to the maximum", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<QuantityStepper label="Quantity" max={10} onChange={onChange} />);

    const input = screen.getByLabelText("Quantity");
    await user.clear(input);
    await user.type(input, "99");
    await user.tab();

    expect(onChange).toHaveBeenLastCalledWith(10);
    expect(input).toHaveValue("10");
  });

  it("selects the value when focused", async () => {
    const user = userEvent.setup();

    render(<QuantityStepper defaultValue={42} label="Quantity" />);

    const input = screen.getByLabelText("Quantity") as HTMLInputElement;
    await user.click(input);

    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(2);
  });

  it("renders an associated hint", () => {
    render(<QuantityStepper hint="Only 3 units available." label="Quantity" max={3} />);

    expect(screen.getByLabelText("Quantity")).toHaveAccessibleDescription(
      "Only 3 units available.",
    );
  });
});
