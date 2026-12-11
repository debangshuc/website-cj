import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  COLD_START_RETRY_MS,
  COLD_START_TIMEOUT_MS,
  COLD_START_WAKE_MS,
  ColdStartNotice,
} from "./components/cold-start-notice";

afterEach(() => {
  vi.useRealTimers();
});

describe("cold-start notice", () => {
  it("renders nothing when the request is not slow", () => {
    render(<ColdStartNotice active={false} />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("explains the wait, offers Retry at 15s and admits the timeout at 60s", () => {
    vi.useFakeTimers();
    const onRetry = vi.fn();

    render(<ColdStartNotice active onRetry={onRetry} />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(COLD_START_WAKE_MS);
    });

    expect(screen.getByText(/Waking up the server/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(COLD_START_RETRY_MS - COLD_START_WAKE_MS);
    });

    const retry = screen.getByRole("button", { name: "Retry" });
    expect(retry).toBeInTheDocument();

    act(() => {
      retry.click();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(COLD_START_TIMEOUT_MS - COLD_START_RETRY_MS);
    });

    expect(screen.getByText(/The server took too long to respond/)).toBeInTheDocument();
  });
});
