import { CircleCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type AuthAlertTone = "error" | "info" | "success";

const tones: Record<AuthAlertTone, string> = {
  error: "border-terracotta-600/40 bg-terracotta-100 text-terracotta-600",
  info: "border-border bg-bg-subtle text-ink-muted",
  success: "border-sage-200 bg-sage-50 text-sage-800",
};

export function AuthAlert({
  tone = "error",
  children,
  className,
}: {
  tone?: AuthAlertTone;
  children: ReactNode;
  className?: string;
}) {
  const Icon = tone === "success" ? CircleCheck : TriangleAlert;

  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2.5 text-small",
        tones[tone],
        className,
      )}
      role={tone === "error" ? "alert" : "status"}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
