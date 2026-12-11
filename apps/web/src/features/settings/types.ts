/** Settings screen types (06-api-contract.md §12, 08-screens/10-settings.md). */

export const SETTINGS_TABS = [
  { value: "business", label: "Business" },
  { value: "inventory", label: "Inventory" },
  { value: "payments", label: "Payments" },
  { value: "receipt", label: "Receipt" },
  { value: "alerts", label: "Alerts" },
  { value: "users", label: "Users" },
  { value: "data", label: "Data" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["value"];

export const DEFAULT_SETTINGS_TAB: SettingsTab = "business";

const SETTINGS_TAB_VALUES = new Set<string>(SETTINGS_TABS.map((tab) => tab.value));

/** Unknown or missing `?tab=` values fall back to the first section. */
export function parseSettingsTab(raw: string | null | undefined): SettingsTab {
  if (raw && SETTINGS_TAB_VALUES.has(raw)) {
    return raw as SettingsTab;
  }

  return DEFAULT_SETTINGS_TAB;
}

export function settingsTabHref(tab: SettingsTab): string {
  return `/settings?tab=${tab}`;
}

export function settingsTabLabel(tab: SettingsTab): string {
  return SETTINGS_TABS.find((item) => item.value === tab)?.label ?? "Business";
}

export interface BusinessSettings {
  business_name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  logo_url: string | null;
}

export interface BusinessSettingsInput {
  business_name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
}

export interface InventorySettings {
  default_low_stock_threshold: number;
}

export interface ReceiptSettings {
  receipt_footer: string | null;
}

export interface AlertsSettings {
  alerts_enabled: boolean;
}

export interface PaymentMethod {
  id: string;
  name: string;
  is_active: boolean;
  sort_order: number;
}

export interface SettingsSnapshot {
  business: BusinessSettings;
  inventory: InventorySettings;
  receipt: ReceiptSettings;
  alerts: AlertsSettings;
  payment_methods: PaymentMethod[];
  currency: string;
  timezone: string;
}

export type PaymentMethodInput = {
  name: string;
  sort_order?: number;
};

export type NotifyTone = "success" | "error" | "info";
export type SettingsNotify = (message: string, tone?: NotifyTone) => void;
export type DirtyChangeHandler = (tab: SettingsTab, dirty: boolean) => void;
