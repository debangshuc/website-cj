import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

function SampleTabs() {
  return (
    <Tabs defaultValue="overview">
      <TabsList aria-label="Product sections">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="stock">Stock history</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">Overview panel</TabsContent>
      <TabsContent value="stock">Stock panel</TabsContent>
      <TabsContent value="settings">Settings panel</TabsContent>
    </Tabs>
  );
}

describe("Tabs", () => {
  it("switches panels on click with correct roles", async () => {
    const user = userEvent.setup();

    render(<SampleTabs />);

    expect(screen.getByRole("tablist", { name: "Product sections" })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Overview panel");

    await user.click(screen.getByRole("tab", { name: "Stock history" }));

    expect(screen.getByRole("tab", { name: "Stock history" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Stock panel");
  });

  it("moves between tabs with arrow keys", async () => {
    const user = userEvent.setup();

    render(<SampleTabs />);

    const overview = screen.getByRole("tab", { name: "Overview" });
    await user.click(overview);
    expect(overview).toHaveFocus();

    await user.keyboard("{ArrowRight}");

    const stock = screen.getByRole("tab", { name: "Stock history" });
    expect(stock).toHaveFocus();
    expect(stock).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Stock panel");
  });

  it("wraps from the last tab to the first with ArrowRight", async () => {
    const user = userEvent.setup();

    render(<SampleTabs />);

    await user.click(screen.getByRole("tab", { name: "Settings" }));
    await user.keyboard("{ArrowRight}");

    expect(screen.getByRole("tab", { name: "Overview" })).toHaveFocus();
  });
});
