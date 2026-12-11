import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export interface PlaceholderSectionProps {
  title: string;
  description: string;
  next: string;
  ticket: string;
}

/**
 * The Users and Data tabs belong to FE-SET-02 and FE-SET-03. This keeps the
 * shell complete without implementing another ticket's behaviour.
 */
export function PlaceholderSection({ title, description, next, ticket }: PlaceholderSectionProps) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-h3 text-ink">{title}</h2>
          <Badge tone="slate">Coming next</Badge>
        </div>
      </CardHeader>
      <CardContent className="flex max-w-xl flex-col gap-2">
        <p className="text-small text-ink-muted">{description}</p>
        <p className="text-small text-ink-muted">{next}</p>
        <p className="text-helper text-ink-muted">Planned in {ticket}.</p>
      </CardContent>
    </Card>
  );
}
