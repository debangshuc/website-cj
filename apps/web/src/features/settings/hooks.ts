"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { ApiClient } from "@/lib/api";
import {
  createPaymentMethod,
  deactivatePaymentMethod,
  getSettings,
  reactivatePaymentMethod,
  removeLogo,
  reorderPaymentMethods,
  updateAlerts,
  updateBusiness,
  updateInventory,
  updatePaymentMethod,
  updateReceipt,
  uploadLogo,
} from "./api";
import type {
  BusinessSettingsInput,
  PaymentMethod,
  PaymentMethodInput,
  SettingsSnapshot,
} from "./types";

export const settingsKeys = {
  detail: ["settings"] as const,
  meta: ["meta"] as const,
};

type SnapshotUpdater = (snapshot: SettingsSnapshot) => SettingsSnapshot;

function patchSnapshot(queryClient: QueryClient, updater: SnapshotUpdater): void {
  queryClient.setQueryData<SettingsSnapshot>(settingsKeys.detail, (current) =>
    current ? updater(current) : current,
  );
}

export function invalidateSettingsData(queryClient: QueryClient): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: settingsKeys.detail }),
    queryClient.invalidateQueries({ queryKey: settingsKeys.meta }),
  ]).then(() => undefined);
}

function sortPaymentMethods(methods: PaymentMethod[]): PaymentMethod[] {
  return [...methods].sort((a, b) => {
    const byOrder = a.sort_order - b.sort_order;
    return byOrder !== 0 ? byOrder : a.name.localeCompare(b.name);
  });
}

export function useSettings(api: ApiClient) {
  return useQuery({
    queryKey: settingsKeys.detail,
    queryFn: () => getSettings(api),
    staleTime: 30_000,
  });
}

export function useUpdateBusiness(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: BusinessSettingsInput) => updateBusiness(api, input),
    onSuccess: (business) => {
      patchSnapshot(queryClient, (snapshot) => ({ ...snapshot, business }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useUploadLogo(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (file: File) => uploadLogo(api, file),
    onSuccess: (snapshot) => {
      queryClient.setQueryData(settingsKeys.detail, snapshot);
      return queryClient.invalidateQueries({ queryKey: settingsKeys.meta });
    },
  });
}

export function useRemoveLogo(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => removeLogo(api),
    onSuccess: () => {
      patchSnapshot(queryClient, (snapshot) => ({
        ...snapshot,
        business: { ...snapshot.business, logo_url: null },
      }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useUpdateInventory(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (threshold: number) => updateInventory(api, threshold),
    onSuccess: (inventory) => {
      patchSnapshot(queryClient, (snapshot) => ({ ...snapshot, inventory }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useUpdateReceipt(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (footer: string | null) => updateReceipt(api, footer),
    onSuccess: (receipt) => {
      patchSnapshot(queryClient, (snapshot) => ({ ...snapshot, receipt }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useUpdateAlerts(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean) => updateAlerts(api, enabled),
    onSuccess: (alerts) => {
      patchSnapshot(queryClient, (snapshot) => ({ ...snapshot, alerts }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useCreatePaymentMethod(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: PaymentMethodInput) => createPaymentMethod(api, input),
    onSuccess: (created) => {
      patchSnapshot(queryClient, (snapshot) => ({
        ...snapshot,
        payment_methods: sortPaymentMethods([...snapshot.payment_methods, created]),
      }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useUpdatePaymentMethod(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: { name?: string; sort_order?: number } }) =>
      updatePaymentMethod(api, id, input),
    onSuccess: (updated) => {
      patchSnapshot(queryClient, (snapshot) => ({
        ...snapshot,
        payment_methods: sortPaymentMethods(
          snapshot.payment_methods.map((method) => (method.id === updated.id ? updated : method)),
        ),
      }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useDeactivatePaymentMethod(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deactivatePaymentMethod(api, id),
    onSuccess: (updated) => {
      patchSnapshot(queryClient, (snapshot) => ({
        ...snapshot,
        payment_methods: snapshot.payment_methods.map((method) =>
          method.id === updated.id ? updated : method,
        ),
      }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useReactivatePaymentMethod(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => reactivatePaymentMethod(api, id),
    onSuccess: (updated) => {
      patchSnapshot(queryClient, (snapshot) => ({
        ...snapshot,
        payment_methods: sortPaymentMethods(
          snapshot.payment_methods.map((method) => (method.id === updated.id ? updated : method)),
        ),
      }));
      return invalidateSettingsData(queryClient);
    },
  });
}

export function useReorderPaymentMethods(api: ApiClient) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ordered: PaymentMethod[]) => reorderPaymentMethods(api, ordered),
    onSuccess: (_, ordered) => {
      patchSnapshot(queryClient, (snapshot) => ({
        ...snapshot,
        payment_methods: ordered.map((method, index) => ({
          ...method,
          sort_order: (index + 1) * 10,
        })),
      }));
      return invalidateSettingsData(queryClient);
    },
  });
}
