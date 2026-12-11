/**
 * Client-side product image preparation (09-business-rules.md §3.7,
 * 08-screens/04-product-detail-and-forms.md §2.5).
 *
 * The source can be up to 10 MB; the browser downscales to 1600 px, converts
 * to WebP and keeps trying lower quality/scale until the result is ≤ 1 MB.
 * The server re-validates everything again after upload.
 */

export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];

export const MAX_IMAGE_SOURCE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_UPLOAD_BYTES = 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 1600;

const TYPE_LABEL = "JPG, PNG or WebP";

export function formatImageSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
  }

  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Returns a user-facing error, or null when the file can be prepared. */
export function validateImageSource(file: Pick<File, "type" | "size" | "name">): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return `Choose a ${TYPE_LABEL} image.`;
  }

  if (file.size === 0) {
    return "That image is empty. Choose another file.";
  }

  if (file.size > MAX_IMAGE_SOURCE_BYTES) {
    return `Choose an image under ${formatImageSize(MAX_IMAGE_SOURCE_BYTES)}.`;
  }

  return null;
}

export interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close?: () => void;
}

export type EncodeImage = (
  image: DecodedImage,
  width: number,
  height: number,
  quality: number,
) => Promise<Blob | null>;

export interface ImageCompressionDeps {
  decode: (file: File) => Promise<DecodedImage>;
  encode: EncodeImage;
}

const QUALITY_STEPS = [0.82, 0.7, 0.6, 0.5, 0.42] as const;
const SCALE_STEPS = [1, 0.75, 0.5, 0.35] as const;

function dimsFor(width: number, height: number, scale: number): { width: number; height: number } {
  const cap = MAX_IMAGE_DIMENSION * scale;
  const longest = Math.max(width, height);
  const ratio = longest > cap ? cap / longest : 1;

  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

/** Shared browser implementation; tests inject a deterministic replacement. */
export function browserImageDeps(): ImageCompressionDeps {
  return {
    async decode(file) {
      if (typeof createImageBitmap === "function") {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
        };
      }

      const url = URL.createObjectURL(file);

      try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => {
          const element = new Image();
          element.onload = () => resolve(element);
          element.onerror = () => reject(new Error("The image could not be read."));
          element.src = url;
        });

        return {
          source: image,
          width: image.naturalWidth,
          height: image.naturalHeight,
        };
      } finally {
        URL.revokeObjectURL(url);
      }
    },

    async encode(image, width, height, quality) {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");

      if (!context) {
        throw new Error("This browser cannot prepare images.");
      }

      context.drawImage(image.source, 0, 0, width, height);

      return new Promise<Blob | null>((resolve) => {
        canvas.toBlob((blob) => resolve(blob), "image/webp", quality);
      });
    },
  };
}

function webpName(originalName: string): string {
  const base = originalName.replace(/\.[^./\\]+$/, "").trim() || "product-image";
  return `${base}.webp`;
}

/**
 * Compresses a source image into a WebP file no larger than 1 MB. Throws a
 * user-facing `Error` when the file cannot be decoded or cannot be made small
 * enough.
 */
export async function compressProductImage(
  file: File,
  deps: ImageCompressionDeps = browserImageDeps(),
): Promise<File> {
  const sourceError = validateImageSource(file);

  if (sourceError) {
    throw new Error(sourceError);
  }

  const decoded = await deps.decode(file);

  try {
    for (const scale of SCALE_STEPS) {
      const target = dimsFor(decoded.width, decoded.height, scale);

      for (const quality of QUALITY_STEPS) {
        const blob = await deps.encode(decoded, target.width, target.height, quality);

        if (blob && blob.size <= MAX_IMAGE_UPLOAD_BYTES) {
          return new File([blob], webpName(file.name), {
            type: "image/webp",
            lastModified: Date.now(),
          });
        }
      }
    }
  } finally {
    decoded.close?.();
  }

  throw new Error(
    `The image is still larger than ${formatImageSize(MAX_IMAGE_UPLOAD_BYTES)} after compression. Try a smaller image.`,
  );
}
