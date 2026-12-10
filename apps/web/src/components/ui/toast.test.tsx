import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "./toast";

function ToastHarness({ onOpenChange = vi.fn() }: { onOpenChange?: (open: boolean) => void }) {
  return (
    <ToastProvider>
      <Toast duration={Infinity} onOpenChange={onOpenChange} open tone="error">
        <div>
          <ToastTitle>Not enough stock</ToastTitle>
          <ToastDescription>Only 3 units of Chibi Enamel Pin are available.</ToastDescription>
        </div>
        <ToastClose />
      </Toast>
      <ToastViewport />
    </ToastProvider>
  );
}

describe("Toast", () => {
  it("exposes errors as an alert with a description", () => {
    render(<ToastHarness />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Not enough stock");
    expect(alert).toHaveTextContent("Only 3 units");
  });

  it("dismisses from the close button", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    render(<ToastHarness onOpenChange={onOpenChange} />);

    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("uses a polite status region for informational toasts", () => {
    render(
      <ToastProvider>
        <Toast duration={Infinity} open tone="success">
          <div>
            <ToastTitle>Product saved</ToastTitle>
            <ToastDescription>The product is up to date.</ToastDescription>
          </div>
        </Toast>
        <ToastViewport />
      </ToastProvider>,
    );

    const statuses = screen.getAllByRole("status");
    expect(statuses.some((status) => status.textContent?.includes("Product saved"))).toBe(true);
  });
});
