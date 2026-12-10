import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";

function DropdownHarness({ onSelect = vi.fn() }: { onSelect?: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary">Row menu</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Actions</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onSelect}>View details</DropdownMenuItem>
        <DropdownMenuItem>Restock</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">Archive product</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

describe("DropdownMenu", () => {
  it("opens on click and selects an item", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(<DropdownHarness onSelect={onSelect} />);

    await user.click(screen.getByRole("button", { name: "Row menu" }));

    const menu = await screen.findByRole("menu");
    expect(menu).toBeInTheDocument();

    await user.click(screen.getByRole("menuitem", { name: "View details" }));
    expect(onSelect).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("is keyboard operable and closes on Escape", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(<DropdownHarness onSelect={onSelect} />);

    await user.tab();
    const trigger = screen.getByRole("button", { name: "Row menu" });
    expect(trigger).toHaveFocus();

    await user.keyboard("{Enter}");
    await screen.findByRole("menu");

    expect(screen.getByRole("menuitem", { name: "View details" })).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("closes with Escape without selecting", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(<DropdownHarness onSelect={onSelect} />);

    await user.click(screen.getByRole("button", { name: "Row menu" }));
    await screen.findByRole("menu");

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(onSelect).not.toHaveBeenCalled();
  });
});
