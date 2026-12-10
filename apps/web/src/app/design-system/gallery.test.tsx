import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DesignSystemGallery } from "./design-system-gallery";

describe("design-system gallery route", () => {
  it("renders the QA gallery without app navigation", () => {
    render(<DesignSystemGallery />);

    expect(screen.getByRole("heading", { level: 1, name: "Design system" })).toBeInTheDocument();
    expect(screen.getByAltText("Retro Chibi logo")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Buttons" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Data table" })).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "Sample products with stock status and price" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Pagination" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
  });

  it("opens the sample dialog from the gallery", async () => {
    const { default: userEvent } = await import("@testing-library/user-event");
    const user = userEvent.setup();

    render(<DesignSystemGallery />);

    await user.click(screen.getByRole("button", { name: "Open confirm dialog" }));

    expect(screen.getByRole("dialog", { name: "Void sale RC-000412?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close dialog" })).toHaveAttribute(
      "aria-label",
      "Close dialog",
    );
  });
});
