"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Toast,
  ToastClose,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  type ToastTone,
} from "@/components/ui/toast";
import { useAuth } from "@/features/auth/use-auth";
import { useSettings } from "./hooks";
import {
  SETTINGS_TABS,
  parseSettingsTab,
  settingsTabHref,
  settingsTabLabel,
  type DirtyChangeHandler,
  type SettingsNotify,
  type SettingsSnapshot,
  type SettingsTab,
} from "./types";
import { AlertsSection } from "./components/alerts-section";
import { BusinessSection } from "./components/business-section";
import { InventorySection } from "./components/inventory-section";
import { PaymentsSection } from "./components/payments-section";
import { PlaceholderSection } from "./components/placeholder-section";
import { ReceiptSection } from "./components/receipt-section";
import { SettingsErrorState, SettingsLoadingState } from "./components/settings-states";

interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

type PendingAction = { type: "tab"; tab: SettingsTab } | { type: "href"; href: string };

const DESKTOP_TABS_QUERY = "(min-width: 768px)";

function subscribeDesktopTabs(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }

  const query = window.matchMedia(DESKTOP_TABS_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getDesktopTabsSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }

  return window.matchMedia(DESKTOP_TABS_QUERY).matches;
}

/** The section nav is vertical from 768px and horizontal below it. */
function useDesktopTabs(): boolean {
  return useSyncExternalStore(subscribeDesktopTabs, getDesktopTabsSnapshot, () => false);
}

interface SectionContentProps {
  tab: SettingsTab;
  snapshot: SettingsSnapshot | undefined;
  pending: boolean;
  failed: boolean;
  error: unknown;
  onRetry: () => void;
  notify: SettingsNotify;
  onDirtyChange: DirtyChangeHandler;
}

function SectionContent({
  tab,
  snapshot,
  pending,
  failed,
  error,
  onRetry,
  notify,
  onDirtyChange,
}: SectionContentProps) {
  if (tab === "users") {
    return (
      <PlaceholderSection
        description="Invite people, change roles and deactivate accounts without touching passwords."
        next="The Users tab will list your team, send invites and enforce the last-owner rule."
        ticket="FE-SET-02"
        title="Users"
      />
    );
  }

  if (tab === "data") {
    return (
      <PlaceholderSection
        description="Download products and sales CSV files, and see image storage usage against the 1 GB budget."
        next="The Data tab will add Owner-only exports and the storage warning at 80% and 100%."
        ticket="FE-SET-03"
        title="Data and exports"
      />
    );
  }

  if (pending) {
    return <SettingsLoadingState onRetry={onRetry} />;
  }

  if (failed && !snapshot) {
    return <SettingsErrorState error={error} onRetry={onRetry} />;
  }

  if (!snapshot) {
    return null;
  }

  switch (tab) {
    case "business":
      return (
        <BusinessSection
          business={snapshot.business}
          notify={notify}
          onDirtyChange={onDirtyChange}
          receiptFooter={snapshot.receipt.receipt_footer}
        />
      );
    case "inventory":
      return (
        <InventorySection
          inventory={snapshot.inventory}
          notify={notify}
          onDirtyChange={onDirtyChange}
        />
      );
    case "payments":
      return <PaymentsSection methods={snapshot.payment_methods} notify={notify} />;
    case "receipt":
      return (
        <ReceiptSection
          business={snapshot.business}
          notify={notify}
          onDirtyChange={onDirtyChange}
          receipt={snapshot.receipt}
        />
      );
    case "alerts":
      return (
        <AlertsSection alerts={snapshot.alerts} notify={notify} onDirtyChange={onDirtyChange} />
      );
    default:
      return null;
  }
}

export function SettingsPage() {
  const { api } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const settingsQuery = useSettings(api);

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    parseSettingsTab(searchParams.get("tab")),
  );
  const desktopTabs = useDesktopTabs();
  const [dirtyTabs, setDirtyTabs] = useState<ReadonlySet<SettingsTab>>(() => new Set());
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const bypassGuardRef = useRef(false);
  const stayButtonRef = useRef<HTMLButtonElement>(null);

  const dirty = dirtyTabs.size > 0;
  const snapshot = settingsQuery.data;

  useEffect(() => {
    if (!pendingAction) {
      return;
    }

    // A tab activation can move focus to the trigger after the dialog opens.
    // Restore focus to the safe action on the next tick.
    const timer = window.setTimeout(() => {
      stayButtonRef.current?.focus();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [pendingAction]);

  const notify = useCallback<SettingsNotify>((message, tone = "success") => {
    setToast({ id: Date.now() + Math.random(), message, tone });
  }, []);

  const handleDirtyChange = useCallback<DirtyChangeHandler>((tab, isDirty) => {
    setDirtyTabs((current) => {
      if (current.has(tab) === isDirty) {
        return current;
      }

      const next = new Set(current);

      if (isDirty) {
        next.add(tab);
      } else {
        next.delete(tab);
      }

      return next;
    });
  }, []);

  const retry = useCallback(() => {
    void settingsQuery.refetch();
  }, [settingsQuery]);

  useEffect(() => {
    if (!dirty) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    function handleLinkClick(event: MouseEvent) {
      if (bypassGuardRef.current || !(event.target instanceof Element)) {
        return;
      }

      const anchor = event.target.closest("a[href]");

      if (!(anchor instanceof HTMLAnchorElement)) {
        return;
      }

      const href = anchor.getAttribute("href");

      if (
        !href ||
        href.startsWith("#") ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download")
      ) {
        return;
      }

      const url = new URL(href, window.location.href);

      if (url.origin !== window.location.origin) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setPendingAction({ type: "href", href: `${url.pathname}${url.search}${url.hash}` });
    }

    function handlePopState() {
      const target = `${window.location.pathname}${window.location.search}`;
      const current = settingsTabHref(activeTab);

      if (target === current) {
        return;
      }

      window.history.pushState(null, "", current);
      setPendingAction({ type: "href", href: target });
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleLinkClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleLinkClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [activeTab, dirty]);

  function goToTab(tab: SettingsTab) {
    setActiveTab(tab);
    router.replace(settingsTabHref(tab), { scroll: false });
  }

  function requestTabChange(next: string) {
    const tab = parseSettingsTab(next);

    if (tab === activeTab) {
      return;
    }

    if (dirty) {
      setPendingAction({ type: "tab", tab });
      return;
    }

    goToTab(tab);
  }

  function stayOnPage() {
    setPendingAction(null);
  }

  function discardAndContinue() {
    const action = pendingAction;
    setDirtyTabs(new Set());
    setPendingAction(null);

    if (!action) {
      return;
    }

    if (action.type === "tab") {
      goToTab(action.tab);
      return;
    }

    bypassGuardRef.current = true;
    router.push(action.href);
    // If navigation is client-side and the page stays mounted, restore the
    // guard once this click has been handled.
    window.setTimeout(() => {
      bypassGuardRef.current = false;
    }, 0);
  }

  return (
    <ToastProvider>
      <div className="flex min-w-0 flex-col gap-6">
        <header className="flex min-w-0 flex-col gap-2">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Retro Chibi</p>
          <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
            Settings
          </h1>
          <p className="max-w-2xl text-body text-ink-muted">
            Business profile, inventory defaults, payments and access. Each section saves on its
            own.
          </p>
        </header>

        <Tabs
          className="flex w-full min-w-0 flex-col"
          onValueChange={requestTabChange}
          orientation={desktopTabs ? "vertical" : "horizontal"}
          value={activeTab}
        >
          <div className="flex min-w-0 flex-col gap-6 md:flex-row md:items-start md:gap-8">
            <TabsList
              aria-label="Settings sections"
              className="flex w-full items-end gap-1 overflow-x-auto border-b border-border pb-0 md:w-52 md:shrink-0 md:flex-col md:items-stretch md:overflow-visible md:border-r md:border-b-0 md:pr-2"
            >
              {SETTINGS_TABS.map((tab) => (
                <TabsTrigger
                  className="h-11 justify-start px-3 text-left sm:h-auto md:mb-0 md:rounded-md md:border-b-0 md:data-[state=active]:bg-sage-50 md:data-[state=active]:text-sage-700"
                  key={tab.value}
                  value={tab.value}
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>

            <div className="min-w-0 flex-1 md:max-w-[720px]">
              {SETTINGS_TABS.map((tab) => (
                <TabsContent className="pt-0" key={tab.value} value={tab.value}>
                  <SectionContent
                    error={settingsQuery.error}
                    failed={settingsQuery.isError}
                    notify={notify}
                    onDirtyChange={handleDirtyChange}
                    onRetry={retry}
                    pending={settingsQuery.isPending}
                    snapshot={snapshot}
                    tab={tab.value}
                  />
                </TabsContent>
              ))}
            </div>
          </div>
        </Tabs>
      </div>

      <Dialog open={pendingAction !== null} onOpenChange={(open) => !open && stayOnPage()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard unsaved changes?</DialogTitle>
            <DialogDescription>
              {pendingAction?.type === "tab"
                ? `Your changes in ${settingsTabLabel(activeTab)} have not been saved. Leaving this section discards them.`
                : "Your changes have not been saved. Leaving this page discards them."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={stayOnPage} ref={stayButtonRef} variant="secondary">
              Stay on this page
            </Button>
            <Button onClick={discardAndContinue} variant="danger">
              Discard changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ToastViewport />
      {toast ? (
        <Toast
          key={toast.id}
          onOpenChange={(open) => {
            if (!open) {
              setToast(null);
            }
          }}
          open
          tone={toast.tone}
        >
          {toast.tone === "error" ? (
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-terracotta-600"
            />
          ) : (
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-sage-600" />
          )}
          <ToastTitle>{toast.message}</ToastTitle>
          <ToastClose />
        </Toast>
      ) : null}
    </ToastProvider>
  );
}

/** Suspense fallback for the deep-linked `?tab=` reader. */
export function SettingsPageFallback() {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Retro Chibi</p>
        <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
          Settings
        </h1>
        <p className="max-w-2xl text-body text-ink-muted">
          Business profile, inventory defaults, payments and access.
        </p>
      </header>
      <SettingsLoadingState onRetry={() => undefined} />
    </div>
  );
}
