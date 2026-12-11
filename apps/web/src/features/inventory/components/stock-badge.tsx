import { Badge } from "@/components/ui/badge";
import type { Product } from "../types";
import { stockStatusInfo } from "../stock";

export function StockBadge({ product }: { product: Product }) {
  const info = stockStatusInfo(product);

  return (
    <Badge dot tone={info.tone}>
      {info.label}
    </Badge>
  );
}
