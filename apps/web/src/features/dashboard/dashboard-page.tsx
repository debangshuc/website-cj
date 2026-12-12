"use client";

import { RefreshCw } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tooltip } from "@/components/ui/tooltip";
import { ColdStartNotice } from "@/components/system/cold-start-notice";
import { WelcomeNotice } from "@/components/app-shell/welcome-notice";
import { useAuth } from "@/features/auth/use-auth";
import { cn } from "@/lib/cn";
import { ApiError } from "@/lib/api";
import { buildDashboardView } from "./view";
import {
  DATE_PRESET_LABELS,
  defaultRange,
  detectDatePreset,
  formatRangeLabel,
  istToday,
  presetRange,
  serverGranularity,
  type DatePreset,
  type DateRange,
} from "./dates";
import { buildDashboardHref, parseDashboardQuery } from "./query";
import { useDashboard } from "./hooks";
import type { GranularityChoice } from "./types";
import { DateRangeControl } from "./components/date-range-control";
import { DashboardErrorState, DashboardSkeleton } from "./components/dashboard-states";
import { KpiRow } from "./components/kpi-row";
import { OperationalStrip } from "./components/operational-strip";
import { SalesChart } from "./components/sales-chart";
import { LowStockCard } from "./components/low-stock-card";
import { RecentSalesCard } from "./components/recent-sales-card";
import { BestSellersCard } from "./components/best-sellers-card";

function hrefKey(href: string): string {
  const index = href.indexOf("?");
  return index >= 0 ? href.slice(index + 1) : "";
}

/**
 * Dashboard at `/` (08-screens/02-dashboard.md). The single aggregate endpoint
 * drives every section; the role comes from the signed-in profile, not from the
 * payload, so Staff never renders money even if the API regresses.
 */
export function DashboardPage() {
  const { api, user } = useAuth();
  const router = useRouter();
  const rawSearchParams = useSearchParams();
  const searchKey = rawSearchParams.toString();

  const isOwner = user?.role === "owner";

  const [today] = useState(() => istToday());
  const [initial] = useState(() => parseDashboardQuery(rawSearchParams, today));
  const [query, setQuery] = useState(initial.query);
  const [preset, setPreset] = useState<DatePreset | null>(initial.preset);
  const [notice, setNotice] = useState(initial.notice);
  const [granularity, setGranularity] = useState<GranularityChoice>("auto");
  const [announcement, setAnnouncement] = useState("");
  const queryRef = useRef(initial.query);
  const lastUrlRef = useRef(searchKey);

  const dashboardQuery = useDashboard(api, query, { enabled: Boolean(user) });
  const data = dashboardQuery.data;
  const view = data ? buildDashboardView(data, isOwner) : null;

  const isInitialLoading = dashboardQuery.isPending && !data;
  const rangeLabel = formatRangeLabel(query.from, query.to);
  const presetLabel = preset ? DATE_PRESET_LABELS[preset] : "Custom range";
  const defaults = defaultRange(today);
  const canClearDates = query.from !== defaults.from || query.to !== defaults.to;
  const effectiveGranularity = serverGranularity(query.from, query.to);

  // Browser back/forward and deep links replace the URL while the dashboard is
  // mounted; mirror that into local state once per URL change.
  useEffect(() => {
    if (searchKey === lastUrlRef.current) {
      return;
    }

    lastUrlRef.current = searchKey;
    const parsed = parseDashboardQuery(new URLSearchParams(searchKey), today);
    queryRef.current = parsed.query;
    setQuery(parsed.query);
    setPreset(parsed.preset);
    setNotice(parsed.notice);
    setGranularity("auto");
  }, [searchKey, today]);

  // A forbidden dashboard has no useful content; the app has a dedicated route.
  useEffect(() => {
    if (dashboardQuery.error instanceof ApiError && dashboardQuery.error.status === 403) {
      router.replace("/unauthorized");
    }
  }, [dashboardQuery.error, router]);

  function applyRange(range: DateRange, label: string) {
    const next = { from: range.from, to: range.to };
    const href = buildDashboardHref(next);

    if (href === buildDashboardHref(queryRef.current)) {
      lastUrlRef.current = hrefKey(href);
      setNotice(null);
      setAnnouncement(`Showing ${label}`);
      // Still write the URL on the first explicit selection, even when the
      // default range already matches the requested preset.
      router.replace(href, { scroll: false });
      return;
    }

    queryRef.current = next;
    lastUrlRef.current = hrefKey(href);
    setQuery(next);
    setPreset(detectDatePreset(next.from, next.to, today));
    setNotice(null);
    setGranularity("auto");
    setAnnouncement(`Showing ${label}`);
    router.replace(href, { scroll: false });
  }

  function handlePreset(nextPreset: DatePreset) {
    applyRange(presetRange(nextPreset, today), DATE_PRESET_LABELS[nextPreset]);
  }

  function handleCustomRange(range: DateRange) {
    applyRange(range, "a custom date range");
  }

  function handleClearDates() {
    applyRange(defaults, "the last 30 days");
  }

  function handleGranularity(value: GranularityChoice) {
    setGranularity(value);
    setAnnouncement(
      value === "auto"
        ? `Automatic ${effectiveGranularity} granularity`
        : `${value === "day" ? "Daily" : value === "week" ? "Weekly" : "Monthly"} totals`,
    );
  }

  function refresh() {
    setAnnouncement("Refreshing dashboard");
    void dashboardQuery.refetch();
  }

  const subtitle = isOwner
    ? "Revenue, profit and stock at a glance."
    : "Stock and sales at a glance.";

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <WelcomeNotice />

      <header className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Retro Chibi</p>
          <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
            Dashboard
          </h1>
          <p className="max-w-2xl text-body text-ink-muted">{subtitle}</p>
          <p className="text-small text-ink-muted">
            <span className="font-semibold">{presetLabel}</span>
            <span aria-hidden="true"> · </span>
            <span>{rangeLabel}</span>
            <span aria-hidden="true"> · </span>
            <span>Asia/Kolkata</span>
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
          <DateRangeControl
            disabled={!user}
            from={query.from}
            onCustomRange={handleCustomRange}
            onPreset={handlePreset}
            preset={preset}
            to={query.to}
            today={today}
          />
          <Tooltip content="Refresh dashboard">
            <Button
              aria-label="Refresh dashboard"
              className="size-10 shrink-0 px-0"
              disabled={isInitialLoading}
              onClick={refresh}
              variant="secondary"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("size-4", dashboardQuery.isFetching && "animate-spin")}
              />
            </Button>
          </Tooltip>
        </div>
      </header>

      {notice ? (
        <p className="text-helper text-ink-muted" role="status">
          {notice}
        </p>
      ) : null}

      <p aria-live="polite" className="sr-only" role="status">
        {announcement}
      </p>

      {data && dashboardQuery.isFetching ? (
        <div
          aria-hidden="true"
          className="h-0.5 w-full overflow-hidden bg-sage-100"
          data-testid="dashboard-refetch-bar"
        >
          <div className="h-full w-1/3 animate-pulse bg-sage-600" />
        </div>
      ) : null}

      <ColdStartNotice active={isInitialLoading} onRetry={refresh} />

      {isInitialLoading ? (
        <DashboardSkeleton />
      ) : dashboardQuery.isError && !view ? (
        <DashboardErrorState error={dashboardQuery.error} onRetry={refresh} />
      ) : view ? (
        <>
          {dashboardQuery.isError ? (
            <Card className="border-terracotta-600/40 p-3" role="alert">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-small text-ink">
                  The dashboard couldn&apos;t refresh. Showing the last results.
                </p>
                <Button onClick={refresh} size="sm" variant="secondary">
                  Retry
                </Button>
              </div>
            </Card>
          ) : null}

          <KpiRow isOwner={Boolean(isOwner)} view={view} />

          {isOwner ? <OperationalStrip counts={view.counts} /> : null}

          <div className="grid min-w-0 gap-5 md:grid-cols-2 xl:grid-cols-12">
            <div className="order-2 min-w-0 md:order-1 xl:col-span-8">
              <SalesChart
                canClearDates={canClearDates}
                granularity={granularity}
                isOwner={Boolean(isOwner)}
                onClearDates={handleClearDates}
                onGranularityChange={handleGranularity}
                rangeLabel={rangeLabel}
                server={effectiveGranularity}
                view={view}
              />
            </div>

            <div className="order-1 min-w-0 md:order-2 xl:col-span-4">
              <LowStockCard
                lowStock={view.lowStock}
                lowStockCount={view.counts.lowStock}
                outOfStockCount={view.counts.outOfStock}
              />
            </div>

            <div className="order-3 min-w-0 xl:col-span-7">
              <RecentSalesCard sales={view.recentSales} />
            </div>

            <div className="order-4 min-w-0 xl:col-span-5">
              <BestSellersCard
                isOwner={Boolean(isOwner)}
                rangeLabel={rangeLabel}
                sellers={view.bestSellers}
              />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
