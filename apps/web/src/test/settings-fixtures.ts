import type { SettingsSnapshot } from "@/features/settings/types";

/** Stable settings payload used by the settings tests. */
export const BASE_SETTINGS: SettingsSnapshot = {
  business: {
    business_name: "Retro Chibi",
    address: "12 Bun Lane\nKolkata 700001",
    phone: "+91 98765 43210",
    email: "hello@retrochibi.test",
    logo_url: null,
  },
  inventory: { default_low_stock_threshold: 5 },
  receipt: { receipt_footer: "Thank you for shopping with Retro Chibi." },
  alerts: { alerts_enabled: true },
  payment_methods: [
    { id: "pm-cash", name: "Cash", is_active: true, sort_order: 10 },
    { id: "pm-upi", name: "UPI", is_active: true, sort_order: 20 },
    { id: "pm-card", name: "Card", is_active: true, sort_order: 30 },
  ],
  currency: "INR",
  timezone: "Asia/Kolkata",
};

export function cloneSettings(overrides: Partial<SettingsSnapshot> = {}): SettingsSnapshot {
  return {
    ...structuredClone(BASE_SETTINGS),
    ...structuredClone(overrides),
  };
}
