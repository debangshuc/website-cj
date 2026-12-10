import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import DashboardRoute from "./page";

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

describe("dashboard placeholder", () => {
  it("renders one page heading and the shell placeholder", () => {
    render(<DashboardRoute />);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByText("This screen is being prepared")).toBeInTheDocument();
  });

  it("keeps the invite welcome message from FND-06", () => {
    window.history.replaceState({}, "", "/?welcome=1");

    render(<DashboardRoute />);

    expect(screen.getByRole("status")).toHaveTextContent("Welcome to Retro Chibi Inventory.");
  });

  it("does not show the welcome message on a normal visit", () => {
    render(<DashboardRoute />);

    expect(screen.queryByText("Welcome to Retro Chibi Inventory.")).not.toBeInTheDocument();
  });
});
