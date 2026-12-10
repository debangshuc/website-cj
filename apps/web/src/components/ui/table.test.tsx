import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "./table";

function SampleTable({ onSort }: { onSort?: () => void }) {
  return (
    <Table caption="Products with stock and price">
      <TableHeader>
        <TableRow>
          <TableHead>Product</TableHead>
          <TableHead>Stock</TableHead>
          <TableHead numeric onSort={onSort} sort="ascending">
            Price
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>Chibi Enamel Pin</TableCell>
          <TableCell>24</TableCell>
          <TableCell numeric>₹349.00</TableCell>
        </TableRow>
        <TableRow selected>
          <TableCell>Bunny Tote Bag</TableCell>
          <TableCell>3</TableCell>
          <TableCell numeric>₹899.00</TableCell>
        </TableRow>
        <TableEmpty colSpan={3}>
          <p>No products match the search.</p>
        </TableEmpty>
      </TableBody>
    </Table>
  );
}

describe("Table", () => {
  it("has a caption, column scopes and sortable header semantics", () => {
    render(<SampleTable />);

    expect(
      screen.getByRole("table", { name: "Products with stock and price" }),
    ).toBeInTheDocument();

    const productHeader = screen.getByRole("columnheader", { name: "Product" });
    expect(productHeader).toHaveAttribute("scope", "col");

    const priceHeader = screen.getByRole("columnheader", { name: "Price" });
    expect(priceHeader).toHaveAttribute("aria-sort", "ascending");
  });

  it("calls onSort from the header button", async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();

    render(<SampleTable onSort={onSort} />);

    await user.click(screen.getByRole("button", { name: /Price/ }));
    expect(onSort).toHaveBeenCalledTimes(1);
  });

  it("right-aligns money cells with tabular numerals", () => {
    render(<SampleTable />);

    const money = screen.getByText("₹349.00");
    expect(money).toHaveClass("text-right");
    expect(money).toHaveClass("tabular-nums");
  });

  it("marks the selected row and keeps the empty state inside the body", () => {
    render(<SampleTable />);

    const selectedRow = screen.getByRole("row", { name: /Bunny Tote Bag/ });
    expect(selectedRow).toHaveAttribute("data-state", "selected");

    expect(screen.getByText("No products match the search.")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader")).toHaveLength(3);
  });
});
