"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/cn";
import { detectDatePreset, presetRange, validateRange, type DatePreset } from "../dates";
import { DATE_PRESET_OPTIONS } from "../query";

export interface DateRangeFilterProps {
  from: string;
  to: string;
  today: string;
  onRangeChange: (from: string, to: string) => void;
  className?: string;
  triggerClassName?: string;
}

/**
 * Preset select plus inline custom dates. Selecting "Custom" only reveals the
 * fields; the URL changes once a valid pair is chosen. Future dates and ranges
 * longer than 731 days are rejected inline (08-screens/05-sales.md §3).
 */
export function DateRangeFilter({
  from,
  to,
  today,
  onRangeChange,
  className,
  triggerClassName,
}: DateRangeFilterProps) {
  const id = useId();
  const preset = detectDatePreset(from, to, today);
  const [customOpen, setCustomOpen] = useState(preset === "custom");
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [error, setError] = useState<string | null>(null);
  const [lastRange, setLastRange] = useState({ from, to });

  // Presets applied elsewhere (Clear filters, URL navigation) win over a
  // locally opened custom panel. Adjusting during render keeps the panel in
  // step without an extra effect pass.
  if (lastRange.from !== from || lastRange.to !== to) {
    setLastRange({ from, to });
    setCustomOpen(detectDatePreset(from, to, today) === "custom");
    setDraftFrom(from);
    setDraftTo(to);
    setError(null);
  }

  function applyDraft(nextFrom: string, nextTo: string) {
    setDraftFrom(nextFrom);
    setDraftTo(nextTo);

    if (!nextFrom || !nextTo) {
      setError(null);
      return;
    }

    const invalid = validateRange(nextFrom, nextTo, today);

    if (invalid) {
      setError(invalid);
      return;
    }

    setError(null);
    onRangeChange(nextFrom, nextTo);
  }

  const errorId = `${id}-error`;

  return (
    <div className={cn("flex w-full flex-col gap-2", className)}>
      <Select
        className="w-full"
        hideLabel
        items={DATE_PRESET_OPTIONS}
        label="Date range"
        onValueChange={(value) => {
          if (value === "custom") {
            setCustomOpen(true);
            setDraftFrom(from);
            setDraftTo(to);
            setError(null);
            return;
          }

          const range = presetRange(value as Exclude<DatePreset, "custom">, today);
          setCustomOpen(false);
          setError(null);
          onRangeChange(range.from, range.to);
        }}
        triggerClassName={triggerClassName}
        value={customOpen ? "custom" : preset}
      />

      {customOpen ? (
        <div className="shadow-1 flex flex-col gap-2 rounded-md border border-border bg-surface p-2">
          <div className="flex gap-2">
            <Input
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              className="h-9"
              hideLabel
              label="From date"
              max={today}
              onChange={(event) => applyDraft(event.target.value, draftTo)}
              type="date"
              value={draftFrom}
            />
            <Input
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              className="h-9"
              hideLabel
              label="To date"
              max={today}
              onChange={(event) => applyDraft(draftFrom, event.target.value)}
              type="date"
              value={draftTo}
            />
          </div>
          {error ? (
            <p className="text-helper text-terracotta-600" id={errorId} role="alert">
              {error}
            </p>
          ) : (
            <p className="text-helper text-ink-muted">Inclusive IST dates, up to 731 days.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
