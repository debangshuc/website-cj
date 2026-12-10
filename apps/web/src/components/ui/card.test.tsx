import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";
import { CardSection } from "./card";
import { KpiCard } from "./kpi-card";

describe("Card and KPI shells", () => {
  it("renders a card section title as a heading", () => {
    render(
      <CardSection description="Latest movements" title="Recent activity">
        <p>Activity list</p>
      </CardSection>,
    );

    expect(screen.getByRole("heading", { level: 3, name: "Recent activity" })).toBeInTheDocument();
    expect(screen.getByText("Latest movements")).toBeInTheDocument();
  });

  it("formats positive and negative deltas with an arrow and sign", () => {
    render(
      <>
        <KpiCard context="vs previous 30 days" delta={12.4} label="Revenue" value="₹1,84,250.00" />
        <KpiCard
          context="vs previous 30 days"
          delta={-3.8}
          label="Gross profit"
          value="₹62,400.00"
        />
      </>,
    );

    expect(screen.getByText("+12.4%")).toBeInTheDocument();
    expect(screen.getByText("-3.8%")).toBeInTheDocument();
    expect(screen.getAllByText("vs previous 30 days")).toHaveLength(2);
    expect(screen.getByText("₹1,84,250.00")).toHaveClass("tabular-nums");
  });

  it("shows a neutral dash and explanation when there is no prior data", () => {
    render(<KpiCard delta={null} label="Units sold" value="1,204" variant="count" />);

    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("No prior data")).toBeInTheDocument();
  });

  it("renders status text alongside the badge colour", () => {
    const { container } = render(
      <Badge dot tone="ochre">
        Low stock
      </Badge>,
    );

    expect(screen.getByText("Low stock")).toBeInTheDocument();
    expect(screen.getByText("Low stock")).toHaveClass("text-helper");
    expect(container.querySelector("span[aria-hidden='true']")).toBeInTheDocument();
  });
});
