import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FileUpload } from "./file-upload";

function makeFile(name: string, type: string, bytes = 16): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

describe("FileUpload", () => {
  it("accepts a JPG, PNG or WebP image and shows a preview", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const file = makeFile("pin.png", "image/png");

    render(<FileUpload onChange={onChange} label="Product image" />);

    await user.upload(screen.getByLabelText("Product image"), file);

    expect(onChange).toHaveBeenCalledWith(file);
    expect(screen.getByText("pin.png")).toBeInTheDocument();
    expect(screen.getByAltText("Preview of pin.png")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Replace" })).toBeInTheDocument();
  });

  it("rejects an oversized file with an inline alert", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const oversized = makeFile("huge.png", "image/png", 1024 * 1024 + 1);

    render(<FileUpload onChange={onChange} label="Product image" />);

    await user.upload(screen.getByLabelText("Product image"), oversized);

    expect(screen.getByRole("alert")).toHaveTextContent("Image must be 1 MB or smaller.");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("rejects an unsupported file type", async () => {
    const onChange = vi.fn();

    render(<FileUpload label="Product image" onChange={onChange} />);

    // `user.upload` honours the input's accept filter, so simulate a drop or an
    // OS-level selection that still reaches the change handler.
    fireEvent.change(screen.getByLabelText("Product image"), {
      target: { files: [makeFile("notes.txt", "text/plain")] },
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Choose a JPEG, PNG, WEBP image.");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("removes the selected file", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const file = makeFile("pin.webp", "image/webp");

    render(<FileUpload onChange={onChange} label="Product image" />);

    await user.upload(screen.getByLabelText("Product image"), file);
    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText("pin.webp")).not.toBeInTheDocument();
  });

  it("announces upload progress when provided", () => {
    render(<FileUpload label="Product image" progress={42} />);

    expect(screen.getByRole("progressbar", { name: "Upload progress" })).toHaveAttribute(
      "aria-valuenow",
      "42",
    );
  });
});
