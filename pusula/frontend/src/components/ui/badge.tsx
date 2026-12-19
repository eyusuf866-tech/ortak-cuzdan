import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

const badge = cva("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap [&_svg]:size-3", {
  variants: {
    tone: {
      neutral: "bg-surface-2 text-muted",
      primary: "bg-primary-soft text-primary",
      success: "bg-success-soft text-success",
      warning: "bg-warning-soft text-warning",
      danger: "bg-danger-soft text-danger",
      outline: "border border-border text-muted",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>) {
  return <span className={cn(badge({ tone }), className)} {...p} />;
}

export const ALERT_TONE: Record<string, "danger" | "warning" | "success" | "neutral"> = {
  red: "danger",
  orange: "warning",
  yellow: "warning",
  green: "success",
};
export const ALERT_LABEL: Record<string, string> = { red: "Kırmızı", orange: "Turuncu", yellow: "Sarı", green: "Yeşil" };

export function AlertDot({ level }: { level: string | null | undefined }) {
  if (!level) return null;
  const color = { red: "bg-danger", orange: "bg-[#f79009]", yellow: "bg-[#fdb022]", green: "bg-success" }[level] || "bg-muted";
  return <span className={cn("inline-block size-2 rounded-full", color)} title={ALERT_LABEL[level]} aria-label={ALERT_LABEL[level]} />;
}
