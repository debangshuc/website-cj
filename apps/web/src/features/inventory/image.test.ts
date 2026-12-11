import { describe, expect, it, vi } from "vitest";
import {
  MAX_IMAGE_SOURCE_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  compressProductImage,
  formatImageSize,
  validateImageSource,
} from "./image";

function fileOfSize(size: number, type = "image/jpeg", name = "photo.jpg"): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe("image source validation", () => {
  it("accepts JPEG, PNG and WebP up to 10 MB", () => {
    expect(validateImageSource(fileOfSize(1024))).toBeNull();
    expect(validateImageSource(fileOfSize(1024, "image/png"))).toBeNull();
    expect(validateImageSource(fileOfSize(1024, "image/webp"))).toBeNull();
  });

  it("rejects other types, empty files and sources over 10 MB", () => {
    expect(validateImageSource(fileOfSize(1024, "image/gif"))).toBe(
      "Choose a JPG, PNG or WebP image.",
    );
    expect(validateImageSource(fileOfSize(0))).toBe("That image is empty. Choose another file.");
    expect(validateImageSource(fileOfSize(MAX_IMAGE_SOURCE_BYTES + 1))).toMatch(/under 10 MB/);
  });
});

describe("compressProductImage", () => {
  it("downscales and re-encodes to WebP under 1 MB", async () => {
    const source = fileOfSize(3 * 1024 * 1024);
    const encode = vi
      .fn()
      .mockResolvedValueOnce(new Blob([new Uint8Array(2 * 1024 * 1024)], { type: "image/webp" }))
      .mockResolvedValueOnce(new Blob([new Uint8Array(700 * 1024)], { type: "image/webp" }));
    const close = vi.fn();

    const result = await compressProductImage(source, {
      decode: async () => ({ source: {} as CanvasImageSource, width: 4000, height: 3000, close }),
      encode,
    });

    expect(result.type).toBe("image/webp");
    expect(result.name).toBe("photo.webp");
    expect(result.size).toBeLessThanOrEqual(MAX_IMAGE_UPLOAD_BYTES);
    expect(encode).toHaveBeenCalledTimes(2);
    expect(encode.mock.calls[0][1]).toBe(1600);
    expect(encode.mock.calls[0][2]).toBe(1200);
    expect(close).toHaveBeenCalled();
  });

  it("fails clearly when every attempt is over 1 MB", async () => {
    await expect(
      compressProductImage(fileOfSize(2048), {
        decode: async () => ({ source: {} as CanvasImageSource, width: 100, height: 100 }),
        encode: async () =>
          new Blob([new Uint8Array(MAX_IMAGE_UPLOAD_BYTES + 1)], {
            type: "image/webp",
          }),
      }),
    ).rejects.toThrow(/still larger than 1.0 MB/);
  });

  it("formats file sizes for the upload hint", () => {
    expect(formatImageSize(500)).toBe("1 KB");
    expect(formatImageSize(700 * 1024)).toBe("700 KB");
    expect(formatImageSize(1024 * 1024)).toBe("1.0 MB");
    expect(formatImageSize(10 * 1024 * 1024)).toBe("10 MB");
  });
});
