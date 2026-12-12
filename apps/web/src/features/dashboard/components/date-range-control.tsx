"use client";

import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  DATE_PRESET_LABELS,
  DATE_PRESETS,
  formatRangeLabel,
  validateRange,
  type DatePreset,
  type DateRange,
} from "../dates";

export interface DateRangeControlProps {
  from: string;
  to: string;
  today: string;
  preset: DatePreset | null;
  disabled?: boolean;
  onPreset: (preset: DatePreset) => void;
  onCustomRange: (range: DateRange) => void;
}

/**
 * Preset menu plus custom-range dialog. The trigger always shows the inclusive
 * IST dates so the 360 px layout is a single readable button
 * (08-screens/02 §3).
 */
export function DateRangeControl({
  from,
  to,
  today,
  preset,
  disabled = false,
  onPreset,
  onCustomRange,
}: DateRangeControlProps) {
  const [customOpen, setCustomOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [error, setError] = useState<string | null>(null);

  const label = formatRangeLabel(from, to);

  function handleCustomOpenChange(open: boolean) {
    setCustomOpen(open);

    if (open) {
      setDraftFrom(from);
      setDraftTo(to);
      setError(null);
    }
  }

  function applyCustomRange() {
    const invalid = validateRange(draftFrom, draftTo, today);

    if (invalid) {
      setError(invalid);
      return;
    }

    setError(null);
    setCustomOpen(false);
    onCustomRange({ from: draftFrom, to: draftTo });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={`Date range: ${label}`}
            className="h-10 max-w-full justify-start gap-2 px-3 sm:justify-center"
            disabled={disabled}
            variant="secondary"
          >
            <CalendarDays aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{label}</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-ink-muted" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Date range</DropdownMenuLabel>
          {DATE_PRESETS.map((option) => (
            <DropdownMenuItem
              key={option}
              onSelect={() => onPreset(option)}
              className="justify-between"
            >
              <span>{DATE_PRESET_LABELS[option]}</span>
              {preset === option ? (
                <Check aria-hidden="true" className="size-4 text-sage-600" />
              ) : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => handleCustomOpenChange(true)}>
            Custom range…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog onOpenChange={handleCustomOpenChange} open={customOpen}>
        <DialogContent size="form">
          <DialogHeader>
            <DialogTitle>Custom range</DialogTitle>
            <DialogDescription>
              Choose inclusive dates in Asia/Kolkata. The maximum range is 731 days.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Input
              label="From"
              max={today}
              onChange={(event) => setDraftFrom(event.target.value)}
              type="date"
              value={draftFrom}
            />
            <Input
              label="To"
              max={today}
              onChange={(event) => setDraftTo(event.target.value)}
              type="date"
              value={draftTo}
            />
          </div>

          {error ? (
            <p className="mt-3 text-helper text-terracotta-600" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button onClick={() => handleCustomOpenChange(false)} variant="secondary">
              Cancel
            </Button>
            <Button onClick={applyCustomRange}>Apply</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
