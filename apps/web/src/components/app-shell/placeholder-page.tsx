import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";

export interface PlaceholderPageProps {
  title: string;
  description: string;
  /** What the next ticket will add to this route. */
  next: string;
  children?: ReactNode;
}

/**
 * FND-07 placeholder. It intentionally contains no business data or API calls;
 * each route's owning ticket replaces the body while keeping the shell.
 */
export function PlaceholderPage({ title, description, next, children }: PlaceholderPageProps) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 flex-col gap-2">
        <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">Retro Chibi</p>
        <h1 className="text-h1 break-words text-ink" id="page-title" tabIndex={-1}>
          {title}
        </h1>
        <p className="max-w-2xl text-body text-ink-muted">{description}</p>
      </header>

      <Card className="p-6">
        <div className="flex max-w-2xl flex-col gap-2">
          <h2 className="text-h3 text-ink">This screen is being prepared</h2>
          <p className="text-small text-ink-muted">{next}</p>
        </div>
        {children}
      </Card>
    </div>
  );
}
