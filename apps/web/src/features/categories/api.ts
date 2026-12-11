import type { ApiClient } from "@/lib/api";
import type { Category, CategoryInput } from "./types";

const CATEGORIES_PATH = "/categories";

function categoryPath(id: string): string {
  return `${CATEGORIES_PATH}/${encodeURIComponent(id)}`;
}

/** Owner-only list. Inactive rows stay visible so they can be reactivated. */
export function listCategories(api: ApiClient): Promise<Category[]> {
  return api.request<Category[]>(`${CATEGORIES_PATH}?include_inactive=true`);
}

export function createCategory(api: ApiClient, input: CategoryInput): Promise<Category> {
  return api.request<Category>(CATEGORIES_PATH, {
    method: "POST",
    body: input,
  });
}

export function updateCategory(
  api: ApiClient,
  id: string,
  input: CategoryInput,
): Promise<Category> {
  return api.request<Category>(categoryPath(id), {
    method: "PATCH",
    body: input,
  });
}

export function deactivateCategory(api: ApiClient, id: string): Promise<Category> {
  return api.request<Category>(`${categoryPath(id)}/deactivate`, { method: "POST" });
}

export function reactivateCategory(api: ApiClient, id: string): Promise<Category> {
  return api.request<Category>(`${categoryPath(id)}/reactivate`, { method: "POST" });
}
