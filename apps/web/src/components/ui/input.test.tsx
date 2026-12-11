import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Input } from "./input";

describe("Input", () => {
  it("associates the label and hint programmatically", () => {
    render(<Input hint="Shown on receipts." label="Product name" />);

    const input = screen.getByLabelText(/Product name/);
    const hint = screen.getByText("Shown on receipts.");

    expect(input).toHaveAccessibleName(/Product name/);
    expect(input).toHaveAttribute("aria-describedby", hint.id);
    expect(input).not.toHaveAttribute("aria-invalid");
    expect(input).toHaveClass("bg-surface-sunken");
  });

  it("announces errors and links them with aria-describedby", () => {
    render(<Input error="This SKU is already used." label="SKU" />);

    const input = screen.getByLabelText(/SKU/);
    const error = screen.getByRole("alert");

    expect(error).toHaveTextContent("This SKU is already used.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toContain(error.id);
  });

  it("merges a caller aria-describedby with the generated hint id", () => {
    render(
      <Input aria-describedby="product-margin-hint" hint="Margin: 54.9%" label="Selling price" />,
    );

    const input = screen.getByLabelText(/Selling price/);
    const hint = screen.getByText("Margin: 54.9%");
    const ids = input.getAttribute("aria-describedby")?.split(" ") ?? [];

    expect(ids).toEqual(expect.arrayContaining(["product-margin-hint", hint.id]));
  });

  it("merges a caller aria-describedby with the generated error id", () => {
    render(
      <Input
        aria-describedby="product-margin-hint"
        error="Enter a purchase price."
        label="Purchase price"
      />,
    );

    const input = screen.getByLabelText(/Purchase price/);
    const error = screen.getByRole("alert");
    const ids = input.getAttribute("aria-describedby")?.split(" ") ?? [];

    expect(ids).toEqual(expect.arrayContaining(["product-margin-hint", error.id]));
  });

  it("marks required fields in text, not only colour", () => {
    render(<Input label="Product name" required />);

    expect(screen.getByText("(required)")).toBeInTheDocument();
    expect(screen.getByLabelText(/Product name/)).toBeRequired();
  });

  it("renders prefix and suffix slots", () => {
    render(<Input label="Purchase price" prefix="₹" suffix="INR" />);

    expect(screen.getByText("₹")).toBeInTheDocument();
    expect(screen.getByText("INR")).toBeInTheDocument();
  });

  it("keeps disabled inputs non-focusable and visually muted", () => {
    render(<Input disabled label="Archived SKU" value="RC-000001" readOnly={false} />);

    const input = screen.getByLabelText(/Archived SKU/);
    expect(input).toBeDisabled();
    expect(input).toHaveClass("disabled:bg-bg-subtle");
  });
});
