/** `GET /categories` item (06-api-contract.md §9). */
export interface Category {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  /** Active products only; historical products keep the reference. */
  product_count: number;
  created_at: string;
  updated_at: string;
}

export interface CategoryInput {
  name: string;
  description: string | null;
}
