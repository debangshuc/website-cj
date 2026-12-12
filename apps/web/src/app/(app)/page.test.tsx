import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import DashboardRoute from "./page";

vi.mock("@/features/dashboard", () => ({
  DashboardPage: () => <h1>Dashboard</h1>,
}));

describe("dashboard route", () => {
  it("delegates to the dashboard feature page", () => {
    render(<DashboardRoute />);

    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
  });
});
