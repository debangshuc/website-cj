"use client";

import { CloudUpload, ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGE_SOURCE_BYTES,
  compressProductImage,
  formatImageSize,
  validateImageSource,
} from "../image";

export interface ProductImageFieldProps {
  /** Persisted image, if any. */
  imageUrl: string | null;
  /** Compressed file waiting to be uploaded (create) or in flight (edit). */
  file: File | null;
  onFileChange: (file: File | null) => void;
  onRemoveImage: () => void;
  uploading?: boolean;
  removing?: boolean;
  error?: string;
  disabled?: boolean;
}

const ACCEPT = ACCEPTED_IMAGE_TYPES.join(",");

/**
 * Recessed image drop zone (07-design-system.md §8.21). It accepts a large
 * source photo, compresses it in the browser and only hands the parent a WebP
 * at or below 1 MB.
 */
export function ProductImageField({
  imageUrl,
  file,
  onFileChange,
  onRemoveImage,
  uploading = false,
  removing = false,
  error,
  disabled = false,
}: ProductImageFieldProps) {
  const inputId = useId();
  const labelId = `${inputId}-label`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Object URLs are derived from the selected file so no effect has to set
  // render state; the cleanup still revokes the previous URL.
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const busy = uploading || removing || preparing;
  const shownError = error ?? localError;
  const describedBy = shownError ? errorId : hintId;

  async function selectFile(next: File | null) {
    if (!next) {
      return;
    }

    setLocalError(null);
    const sourceError = validateImageSource(next);

    if (sourceError) {
      setLocalError(sourceError);
      onFileChange(null);
      return;
    }

    setPreparing(true);

    try {
      const compressed = await compressProductImage(next);
      onFileChange(compressed);
    } catch (caught) {
      setLocalError(
        caught instanceof Error && caught.message
          ? caught.message
          : "That image could not be prepared. Try another file.",
      );
      onFileChange(null);
    } finally {
      setPreparing(false);
    }
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    void selectFile(event.target.files?.[0] ?? null);
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);

    if (disabled || busy) {
      return;
    }

    void selectFile(event.dataTransfer.files?.[0] ?? null);
  }

  function clearSelection() {
    setLocalError(null);
    onFileChange(null);
  }

  const hasPreview = Boolean(file && previewUrl) || Boolean(!file && imageUrl);
  const previewSource = file && previewUrl ? previewUrl : imageUrl;

  return (
    <div className="flex w-full flex-col gap-1.5">
      <span className="text-small font-semibold text-ink-muted" id={labelId}>
        Image
      </span>

      <div
        className={cn(
          "rounded-md border border-dashed border-border-strong bg-surface-sunken p-1 shadow-well transition-colors duration-[var(--duration-hover)]",
          dragging && "border-sage-500 bg-sage-50",
          (disabled || busy) && "opacity-80",
        )}
        onDragLeave={() => setDragging(false)}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled && !busy) {
            setDragging(true);
          }
        }}
        onDrop={handleDrop}
      >
        <input
          accept={ACCEPT}
          aria-describedby={describedBy}
          aria-invalid={shownError ? true : undefined}
          aria-labelledby={labelId}
          className="sr-only"
          disabled={disabled || busy}
          id={inputId}
          onChange={handleInput}
          ref={inputRef}
          type="file"
        />

        {hasPreview && previewSource ? (
          <div className="flex flex-col gap-2">
            <div className="relative aspect-video w-full overflow-hidden rounded-sm bg-bg-subtle">
              {/* eslint-disable-next-line @next/next/no-img-element -- blob/data previews and public Supabase URLs */}
              <img
                alt={file ? `Preview of ${file.name}` : "Current product image"}
                className="size-full object-contain"
                src={previewSource}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
              <p className="min-w-0 flex-1 truncate text-small text-ink">
                {file ? (
                  <>
                    {file.name}
                    <span className="ml-2 text-ink-muted">{formatImageSize(file.size)}</span>
                  </>
                ) : (
                  "Current image"
                )}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  disabled={disabled || busy}
                  onClick={() => inputRef.current?.click()}
                  size="sm"
                  variant="secondary"
                >
                  Replace
                </Button>
                <Button
                  disabled={disabled || busy}
                  leadingIcon={<Trash2 aria-hidden="true" className="size-4" />}
                  onClick={() => {
                    if (file) {
                      clearSelection();
                    } else {
                      onRemoveImage();
                    }
                  }}
                  size="sm"
                  variant="ghost"
                >
                  Remove
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <label
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-sm px-4 py-8 text-center",
              (disabled || busy) && "cursor-not-allowed",
            )}
            htmlFor={inputId}
          >
            <span
              aria-hidden="true"
              className="flex size-10 items-center justify-center rounded-full bg-sage-50 text-sage-600"
            >
              {dragging ? <ImagePlus className="size-5" /> : <CloudUpload className="size-5" />}
            </span>
            <span className="text-body text-ink">Drag an image here or choose a file</span>
            <span className="text-helper text-ink-muted">
              JPG, PNG or WebP · max {formatImageSize(MAX_IMAGE_SOURCE_BYTES)} before compression
            </span>
          </label>
        )}
      </div>

      {preparing ? (
        <p
          aria-live="polite"
          className="flex items-center gap-2 text-helper text-ink-muted"
          role="status"
        >
          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
          Compressing…
        </p>
      ) : uploading ? (
        <p
          aria-live="polite"
          className="flex items-center gap-2 text-helper text-ink-muted"
          role="status"
        >
          <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
          Uploading image…
        </p>
      ) : null}

      {shownError ? (
        <p className="text-helper text-terracotta-600" id={errorId} role="alert">
          {shownError}
        </p>
      ) : (
        <p className="text-helper text-ink-muted" id={hintId}>
          Photos are downscaled to 1600 px and converted to WebP, up to 1 MB. The server checks the
          file again.
        </p>
      )}
    </div>
  );
}
