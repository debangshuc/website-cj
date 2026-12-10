"use client";

import { CloudUpload, ImagePlus, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./button";

const DEFAULT_ACCEPT = ["image/jpeg", "image/png", "image/webp"] as const;
const DEFAULT_MAX_BYTES = 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

export interface FileUploadProps {
  label: string;
  hint?: string;
  /** Accepted MIME types. Defaults to JPG, PNG and WebP. */
  accept?: readonly string[];
  maxSizeBytes?: number;
  onChange?: (file: File | null) => void;
  /** 0–100 while an upload is in flight; omit when idle. */
  progress?: number;
  error?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function FileUpload({
  label,
  hint,
  accept = DEFAULT_ACCEPT,
  maxSizeBytes = DEFAULT_MAX_BYTES,
  onChange,
  progress,
  error,
  disabled = false,
  id,
  className,
}: FileUploadProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const labelId = `${inputId}-label`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [internalError, setInternalError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const shownError = error ?? internalError;
  const hintText =
    hint ??
    `${accept.map((type) => type.replace("image/", "").toUpperCase()).join(", ")} · max ${formatBytes(maxSizeBytes)}`;

  function selectFile(nextFile: File | null) {
    if (!nextFile) {
      return;
    }

    if (!accept.includes(nextFile.type)) {
      setInternalError(
        `Choose a ${accept.map((type) => type.split("/")[1]?.toUpperCase()).join(", ")} image.`,
      );
      return;
    }

    if (nextFile.size > maxSizeBytes) {
      setInternalError(`Image must be ${formatBytes(maxSizeBytes)} or smaller.`);
      return;
    }

    setInternalError(null);
    setFile(nextFile);
    setPreviewUrl(typeof URL.createObjectURL === "function" ? URL.createObjectURL(nextFile) : null);
    onChange?.(nextFile);
  }

  function removeFile() {
    setFile(null);
    setPreviewUrl(null);
    setInternalError(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
    onChange?.(null);
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    selectFile(event.target.files?.[0] ?? null);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (disabled) {
      return;
    }
    selectFile(event.dataTransfer.files?.[0] ?? null);
  }

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      <span className="text-small font-semibold text-ink-muted" id={labelId}>
        {label}
      </span>

      <div
        className={cn(
          "rounded-md border border-dashed border-border-strong bg-surface-sunken p-1 shadow-well transition-colors duration-[var(--duration-hover)]",
          dragging && "border-sage-500 bg-sage-50",
          disabled && "cursor-not-allowed bg-bg-subtle opacity-60 shadow-none",
        )}
        onDragLeave={() => setDragging(false)}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) {
            setDragging(true);
          }
        }}
        onDrop={handleDrop}
      >
        <input
          accept={accept.join(",")}
          aria-describedby={hintText ? hintId : undefined}
          aria-labelledby={labelId}
          className="sr-only"
          disabled={disabled}
          id={inputId}
          onChange={handleInput}
          ref={inputRef}
          type="file"
        />

        {file && previewUrl ? (
          <div className="flex flex-col gap-2">
            <div className="relative aspect-video w-full overflow-hidden rounded-sm bg-bg-subtle">
              <Image
                alt={`Preview of ${file.name}`}
                className="object-contain"
                fill
                sizes="(max-width: 640px) 100vw, 560px"
                src={previewUrl}
                unoptimized
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1">
              <p className="min-w-0 flex-1 truncate text-small text-ink">{file.name}</p>
              <div className="flex items-center gap-2">
                <Button onClick={() => inputRef.current?.click()} size="sm" variant="secondary">
                  Replace
                </Button>
                <Button
                  leadingIcon={<X aria-hidden="true" className="size-4" />}
                  onClick={removeFile}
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
              disabled && "cursor-not-allowed",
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
            <span className="text-helper text-ink-muted">{hintText}</span>
          </label>
        )}
      </div>

      {progress !== undefined ? (
        <div
          aria-label="Upload progress"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={Math.round(progress)}
          className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle"
          role="progressbar"
        >
          <div className="h-full rounded-full bg-sage-500" style={{ width: `${progress}%` }} />
        </div>
      ) : null}

      {shownError ? (
        <p className="text-helper text-terracotta-600" role="alert">
          {shownError}
        </p>
      ) : (
        <p className="text-helper text-ink-muted" id={hintId}>
          Images are compressed to WebP before upload.
        </p>
      )}
    </div>
  );
}
