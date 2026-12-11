import type { ApiClient } from "@/lib/api";
import type {
  AlertsSettings,
  BusinessSettings,
  BusinessSettingsInput,
  InventorySettings,
  PaymentMethod,
  PaymentMethodInput,
  ReceiptSettings,
  SettingsSnapshot,
} from "./types";

const SETTINGS_PATH = "/settings";
const PAYMENT_METHODS_PATH = "/payment-methods";

export function getSettings(api: ApiClient): Promise<SettingsSnapshot> {
  return api.request<SettingsSnapshot>(SETTINGS_PATH);
}

export function updateBusiness(
  api: ApiClient,
  input: BusinessSettingsInput,
): Promise<BusinessSettings> {
  return api.request<BusinessSettings>(`${SETTINGS_PATH}/business`, {
    method: "PATCH",
    body: input,
  });
}

export function uploadLogo(api: ApiClient, file: File): Promise<SettingsSnapshot> {
  const form = new FormData();
  form.append("file", file);

  return api.request<SettingsSnapshot>(`${SETTINGS_PATH}/logo`, {
    method: "POST",
    body: form,
  });
}

export function removeLogo(api: ApiClient): Promise<void> {
  return api.request<void>(`${SETTINGS_PATH}/logo`, { method: "DELETE" });
}

export function updateInventory(
  api: ApiClient,
  defaultLowStockThreshold: number,
): Promise<InventorySettings> {
  return api.request<InventorySettings>(`${SETTINGS_PATH}/inventory`, {
    method: "PATCH",
    body: { default_low_stock_threshold: defaultLowStockThreshold },
  });
}

export function updateReceipt(
  api: ApiClient,
  receiptFooter: string | null,
): Promise<ReceiptSettings> {
  return api.request<ReceiptSettings>(`${SETTINGS_PATH}/receipt`, {
    method: "PATCH",
    body: { receipt_footer: receiptFooter },
  });
}

export function updateAlerts(api: ApiClient, alertsEnabled: boolean): Promise<AlertsSettings> {
  return api.request<AlertsSettings>(`${SETTINGS_PATH}/alerts`, {
    method: "PATCH",
    body: { alerts_enabled: alertsEnabled },
  });
}

export function createPaymentMethod(
  api: ApiClient,
  input: PaymentMethodInput,
): Promise<PaymentMethod> {
  return api.request<PaymentMethod>(PAYMENT_METHODS_PATH, {
    method: "POST",
    body: input,
  });
}

export function updatePaymentMethod(
  api: ApiClient,
  id: string,
  input: { name?: string; sort_order?: number },
): Promise<PaymentMethod> {
  return api.request<PaymentMethod>(`${PAYMENT_METHODS_PATH}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: input,
  });
}

export function deactivatePaymentMethod(api: ApiClient, id: string): Promise<PaymentMethod> {
  return api.request<PaymentMethod>(
    `${PAYMENT_METHODS_PATH}/${encodeURIComponent(id)}/deactivate`,
    { method: "POST" },
  );
}

export function reactivatePaymentMethod(api: ApiClient, id: string): Promise<PaymentMethod> {
  return api.request<PaymentMethod>(
    `${PAYMENT_METHODS_PATH}/${encodeURIComponent(id)}/reactivate`,
    { method: "POST" },
  );
}

/**
 * Persist the new order with stable 10-point steps. Only rows whose stored
 * sort order changed are patched, sequentially so two writes can never race.
 */
export async function reorderPaymentMethods(
  api: ApiClient,
  ordered: PaymentMethod[],
): Promise<void> {
  for (const [index, method] of ordered.entries()) {
    const sortOrder = (index + 1) * 10;

    if (method.sort_order !== sortOrder) {
      await updatePaymentMethod(api, method.id, { sort_order: sortOrder });
    }
  }
}
