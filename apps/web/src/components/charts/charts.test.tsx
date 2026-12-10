import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  ChartEmptyState,
  ChartFrame,
  ChartLegend,
  ChartLoadingState,
  ChartTooltipContent,
} from ".";

describe("Chart primitives", () => {
  it("renders a frame with a title, legend and text summary", () => {
    render(
      <ChartFrame
        description="Last four months"
        legend={<ChartLegend items={[{ color: "var(--chart-revenue)", label: "Revenue" }]} />}
        summary="Revenue rose from ₹84,000 to ₹1,84,250."
        title="Revenue"
      >
        <p>Chart canvas</p>
      </ChartFrame>,
    );

    expect(screen.getByRole("heading", { level: 3, name: "Revenue" })).toBeInTheDocument();
    expect(screen.getByText("Last four months")).toBeInTheDocument();
    expect(screen.getByText("Revenue", { selector: "li" })).toBeInTheDocument();
    expect(screen.getByText("Chart canvas")).toBeInTheDocument();
    expect(screen.getByText("Revenue rose from ₹84,000 to ₹1,84,250.")).toBeInTheDocument();
  });

  it("renders a busy loading state", () => {
    render(<ChartFrame loading summary="Loading revenue." title="Revenue" />);

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading chart");
  });

  it("renders the empty state message instead of a chart", () => {
    render(<ChartEmptyState message="No sales in this period" />);

    expect(screen.getByText("No sales in this period")).toBeInTheDocument();
  });

  it("formats tooltip rows with tabular numerals", () => {
    render(
      <ChartTooltipContent
        active
        label="December"
        payload={[
          {
            color: "var(--chart-revenue)",
            dataKey: "revenue",
            name: "Revenue",
            value: "₹1,84,250",
          },
          {
            color: "var(--chart-profit)",
            dataKey: "profit",
            name: "Gross profit",
            value: "₹62,400",
          },
        ]}
      />,
    );

    expect(screen.getByText("December")).toBeInTheDocument();
    expect(screen.getByText("Revenue")).toBeInTheDocument();
    expect(screen.getByText("₹1,84,250")).toHaveClass("tabular-nums");
    expect(screen.getByText("₹62,400")).toHaveClass("tabular-nums");
  });

  it("renders nothing for an inactive tooltip", () => {
    const { container } = render(<ChartTooltipContent active={false} payload={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("renders a skeleton loading shell", () => {
    render(<ChartLoadingState height={120} />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading chart");
  });
});
