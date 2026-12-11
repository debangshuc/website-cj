"use client";

import { ArrowDown, ArrowUp, CreditCard, Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Tooltip } from "@/components/ui/tooltip";
import { useAuth } from "@/features/auth/use-auth";
import { LAST_ACTIVE_PAYMENT_METHOD_MESSAGE, isApiErrorCode, messageForError } from "../errors";
import {
  useDeactivatePaymentMethod,
  useReactivatePaymentMethod,
  useReorderPaymentMethods,
} from "../hooks";
import type { PaymentMethod, SettingsNotify } from "../types";
import { PaymentMethodDialog } from "./payment-method-dialog";

type DialogTarget = { mode: "create" } | { mode: "edit"; method: PaymentMethod };

export interface PaymentsSectionProps {
  methods: PaymentMethod[];
  notify: SettingsNotify;
}

function sortedMethods(methods: PaymentMethod[]): PaymentMethod[] {
  return [...methods].sort((a, b) => {
    const byOrder = a.sort_order - b.sort_order;
    return byOrder !== 0 ? byOrder : a.name.localeCompare(b.name);
  });
}

/**
 * Payment methods save immediately: add, rename, reorder and
 * deactivate/reactivate each call the API and refresh `/meta`.
 */
export function PaymentsSection({ methods, notify }: PaymentsSectionProps) {
  const { api } = useAuth();
  const deactivateMutation = useDeactivatePaymentMethod(api);
  const reactivateMutation = useReactivatePaymentMethod(api);
  const reorderMutation = useReorderPaymentMethods(api);

  const [dialogTarget, setDialogTarget] = useState<DialogTarget | null>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ordered = useMemo(() => sortedMethods(methods), [methods]);
  const activeCount = ordered.filter((method) => method.is_active).length;
  const busy =
    deactivateMutation.isPending || reactivateMutation.isPending || reorderMutation.isPending;

  function rememberFocus(trigger?: HTMLElement | null) {
    setReturnFocus(
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
    );
  }

  async function handleMove(method: PaymentMethod, direction: -1 | 1) {
    const index = ordered.findIndex((item) => item.id === method.id);
    const targetIndex = index + direction;

    if (index < 0 || targetIndex < 0 || targetIndex >= ordered.length) {
      return;
    }

    const next = [...ordered];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    setError(null);

    try {
      await reorderMutation.mutateAsync(next);
      notify("Payment methods reordered");
    } catch (caught) {
      setError(messageForError(caught));
      notify(messageForError(caught), "error");
    }
  }

  async function handleDeactivate(method: PaymentMethod) {
    setError(null);

    if (activeCount <= 1) {
      setError(LAST_ACTIVE_PAYMENT_METHOD_MESSAGE);
      return;
    }

    try {
      await deactivateMutation.mutateAsync(method.id);
      notify("Payment method deactivated");
    } catch (caught) {
      if (isApiErrorCode(caught, "LAST_ACTIVE_PAYMENT_METHOD")) {
        setError(LAST_ACTIVE_PAYMENT_METHOD_MESSAGE);
        return;
      }

      const message = messageForError(caught);
      setError(message);
      notify(message, "error");
    }
  }

  async function handleReactivate(method: PaymentMethod) {
    setError(null);

    try {
      await reactivateMutation.mutateAsync(method.id);
      notify("Payment method reactivated");
    } catch (caught) {
      const message = messageForError(caught);
      setError(message);
      notify(message, "error");
    }
  }

  return (
    <Card data-testid="payments-section">
      <CardHeader className="flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-h3 text-ink">Payment methods</h2>
          <p className="text-small text-ink-muted">
            Changes save immediately. Inactive methods stay on historical sales but are hidden from
            sale entry.
          </p>
        </div>
        <Button
          className="h-11 w-full sm:h-10 sm:w-auto"
          leadingIcon={<Plus aria-hidden="true" className="size-4" />}
          onClick={(event) => {
            rememberFocus(event.currentTarget);
            setDialogTarget({ mode: "create" });
          }}
        >
          Add payment method
        </Button>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {error ? (
          <p
            className="rounded-md border border-terracotta-600/40 bg-terracotta-100 p-3 text-small text-terracotta-600"
            role="alert"
          >
            {error}
          </p>
        ) : null}

        {ordered.length === 0 ? (
          <EmptyState
            action={
              <Button
                onClick={(event) => {
                  rememberFocus(event.currentTarget);
                  setDialogTarget({ mode: "create" });
                }}
              >
                Add your first payment method
              </Button>
            }
            description="Payment methods appear when recording a sale. Add at least one to begin."
            icon={CreditCard}
            title="No payment methods yet"
          />
        ) : (
          <ul aria-label="Payment methods" className="divide-y divide-border">
            {ordered.map((method, index) => (
              <li
                className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                key={method.id}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-body-strong text-ink">{method.name}</span>
                  <Badge tone={method.is_active ? "sage" : "slate"}>
                    {method.is_active ? "Active" : "Inactive"}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <Tooltip content="Move up">
                    <Button
                      aria-label={`Move ${method.name} up`}
                      className="size-11 px-0 sm:size-8"
                      disabled={index === 0 || busy}
                      onClick={() => void handleMove(method, -1)}
                      size="sm"
                      variant="ghost"
                    >
                      <ArrowUp aria-hidden="true" className="size-4" />
                    </Button>
                  </Tooltip>
                  <Tooltip content="Move down">
                    <Button
                      aria-label={`Move ${method.name} down`}
                      className="size-11 px-0 sm:size-8"
                      disabled={index === ordered.length - 1 || busy}
                      onClick={() => void handleMove(method, 1)}
                      size="sm"
                      variant="ghost"
                    >
                      <ArrowDown aria-hidden="true" className="size-4" />
                    </Button>
                  </Tooltip>

                  <Button
                    aria-label={`Rename ${method.name}`}
                    className="h-11 px-3 sm:h-8"
                    disabled={busy}
                    leadingIcon={<Pencil aria-hidden="true" className="size-4" />}
                    onClick={(event) => {
                      rememberFocus(event.currentTarget);
                      setDialogTarget({ mode: "edit", method });
                    }}
                    size="sm"
                    variant="ghost"
                  >
                    Rename
                  </Button>

                  {method.is_active ? (
                    <Button
                      aria-label={`Deactivate ${method.name}`}
                      className="h-11 px-3 sm:h-8"
                      disabled={busy}
                      onClick={() => void handleDeactivate(method)}
                      size="sm"
                      variant="danger"
                    >
                      Deactivate
                    </Button>
                  ) : (
                    <Button
                      aria-label={`Reactivate ${method.name}`}
                      className="h-11 px-3 sm:h-8"
                      disabled={busy}
                      onClick={() => void handleReactivate(method)}
                      size="sm"
                      variant="secondary"
                    >
                      Reactivate
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      {dialogTarget ? (
        <PaymentMethodDialog
          method={dialogTarget.mode === "edit" ? dialogTarget.method : undefined}
          methods={ordered}
          onClose={() => setDialogTarget(null)}
          onSaved={(message) => {
            setDialogTarget(null);
            setError(null);
            notify(message);
          }}
          returnFocus={returnFocus}
        />
      ) : null}
    </Card>
  );
}
