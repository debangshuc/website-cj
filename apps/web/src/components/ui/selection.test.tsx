import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Checkbox } from "./checkbox";
import { RadioGroup } from "./radio-group";
import { Switch } from "./switch";

describe("selection controls", () => {
  it("toggles a checkbox from its label row", async () => {
    const user = userEvent.setup();

    render(<Checkbox defaultChecked label="Low stock alerts" />);

    const checkbox = screen.getByRole("checkbox", { name: "Low stock alerts" });
    expect(checkbox).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByText("Low stock alerts"));
    expect(checkbox).toHaveAttribute("aria-checked", "false");
  });

  it("operates a checkbox with the keyboard", async () => {
    const user = userEvent.setup();

    render(<Checkbox label="Pin to dashboard" />);

    const checkbox = screen.getByRole("checkbox", { name: "Pin to dashboard" });
    await user.tab();
    expect(checkbox).toHaveFocus();

    await user.keyboard(" ");
    expect(checkbox).toHaveAttribute("aria-checked", "true");
  });

  it("moves between radio options with arrow keys", async () => {
    const user = userEvent.setup();

    render(
      <RadioGroup
        defaultValue="owner"
        label="Role"
        options={[
          { label: "Owner", value: "owner" },
          { label: "Staff", value: "staff" },
        ]}
      />,
    );

    const owner = screen.getByRole("radio", { name: "Owner" });
    const staff = screen.getByRole("radio", { name: "Staff" });
    expect(owner).toHaveAttribute("aria-checked", "true");

    await user.click(owner);
    await user.keyboard("{ArrowDown}");

    expect(staff).toHaveFocus();

    await user.keyboard(" ");

    expect(staff).toHaveAttribute("aria-checked", "true");
    expect(owner).toHaveAttribute("aria-checked", "false");
  });

  it("toggles a switch and exposes its state", async () => {
    const user = userEvent.setup();

    render(<Switch hint="Applies to new sales." label="Round cash totals" />);

    const control = screen.getByRole("switch", { name: "Round cash totals" });
    expect(control).toHaveAttribute("aria-checked", "false");

    await user.click(control);
    expect(control).toHaveAttribute("aria-checked", "true");
  });

  it("respects disabled selection controls", async () => {
    const user = userEvent.setup();

    render(<Checkbox disabled label="Disabled checkbox" />);

    const checkbox = screen.getByRole("checkbox", { name: "Disabled checkbox" });
    await user.click(checkbox);
    expect(checkbox).toHaveAttribute("aria-checked", "false");
  });
});
