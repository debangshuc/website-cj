"use client";

import { LoaderCircle, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { cn } from "@/lib/cn";

export interface SearchInputProps {
  /** Visible label. Hide it with `hideLabel` when the toolbar context is obvious. */
  label: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /**
   * Called after the 300 ms debounce settles. Search screens can use this to
   * trigger a fetch without debouncing at every call site.
   */
  onSearch?: (value: string) => void;
  loading?: boolean;
  placeholder?: string;
  id?: string;
  hideLabel?: boolean;
  focusShortcut?: boolean;
  className?: string;
  disabled?: boolean;
}

export function SearchInput({
  label,
  value,
  defaultValue = "",
  onChange,
  onSearch,
  loading = false,
  placeholder,
  id,
  hideLabel = false,
  focusShortcut = false,
  className,
  disabled = false,
}: SearchInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const inputRef = useRef<HTMLInputElement>(null);
  const [internalValue, setInternalValue] = useState(defaultValue);
  const currentValue = value ?? internalValue;

  useEffect(() => {
    if (!onSearch) {
      return;
    }

    const timer = window.setTimeout(() => onSearch(currentValue), 300);
    return () => window.clearTimeout(timer);
  }, [currentValue, onSearch]);

  useEffect(() => {
    if (!focusShortcut) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (event.key === "/" && !isTyping && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [focusShortcut]);

  function update(nextValue: string) {
    if (value === undefined) {
      setInternalValue(nextValue);
    }
    onChange?.(nextValue);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    update(event.target.value);
  }

  function clear() {
    update("");
    inputRef.current?.focus();
  }

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      <label
        className={cn("text-small font-semibold text-ink-muted", hideLabel && "sr-only")}
        htmlFor={inputId}
      >
        {label}
      </label>

      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-ink-subtle"
        />

        <input
          className="h-10 w-full rounded-md border border-border bg-surface-sunken pr-10 pl-10 text-body text-ink shadow-well transition-[border-color,box-shadow] duration-[var(--duration-hover)] placeholder:text-ink-muted focus:border-sage-500 focus:outline-none focus-visible:shadow-[var(--shadow-sunken),var(--shadow-focus)] disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:text-ink-muted disabled:opacity-60 disabled:shadow-none"
          disabled={disabled}
          id={inputId}
          onChange={handleChange}
          placeholder={placeholder}
          ref={inputRef}
          type="search"
          value={currentValue}
        />

        <span className="absolute inset-y-0 right-2 flex items-center">
          {loading ? (
            <span aria-label="Searching" className="px-1" role="status">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-ink-muted" />
            </span>
          ) : currentValue ? (
            <button
              aria-label="Clear search"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-sm text-ink-muted transition-colors duration-[var(--duration-hover)] hover:bg-sage-50 hover:text-ink"
              onClick={clear}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          ) : null}
        </span>
      </div>
    </div>
  );
}
