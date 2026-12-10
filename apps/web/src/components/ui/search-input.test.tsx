import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchInput } from "./search-input";

describe("SearchInput", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("has a clear button once there is a query", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<SearchInput label="Search products" onChange={onChange} />);

    const input = screen.getByLabelText("Search products");
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();

    await user.type(input, "pin");
    expect(input).toHaveValue("pin");

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveValue("");
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(input).toHaveFocus();
  });

  it("debounces onSearch by 300 ms", () => {
    vi.useFakeTimers();
    const onSearch = vi.fn();

    render(<SearchInput label="Search sales" onSearch={onSearch} value="RC-000412" />);

    expect(onSearch).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(onSearch).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onSearch).toHaveBeenCalledWith("RC-000412");
  });

  it("shows a busy status while a search is in flight", () => {
    render(<SearchInput label="Search products" loading value="pin" />);

    expect(screen.getByRole("status", { name: "Searching" })).toBeInTheDocument();
  });

  it("focuses the field when / is pressed outside a form control", () => {
    render(<SearchInput focusShortcut label="Search products" />);

    const input = screen.getByLabelText("Search products");
    expect(input).not.toHaveFocus();

    fireEvent.keyDown(document, { key: "/" });
    expect(input).toHaveFocus();

    fireEvent.keyDown(input, { key: "/" });
    expect(input).toHaveFocus();
  });
});
