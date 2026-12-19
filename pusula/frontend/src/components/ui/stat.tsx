import { ArrowDownRight, ArrowUpRight, Info, Minus } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { cn } from "@/lib/utils";
import { Tip } from "./tooltip";

export function Delta({ value, suffix = "", digits = 2, className, invert }: { value: number | null | undefined; suffix?: string; digits?: number; className?: string; invert?: boolean }) {
  if (value === null || value === undefined) return <span className={cn("text-muted", className)}>—</span>;
  const good = invert ? value < 0 : value > 0;
  const bad = invert ? value > 0 : value < 0;
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  const s = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(value));
  return (
    <span className={cn("num inline-flex items-center gap-0.5 font-medium", good && "text-success", bad && "text-danger", !good && !bad && "text-muted", className)}>
      <Icon className="size-3.5" />
      {value > 0 ? "+" : value < 0 ? "−" : ""}
      {s}
      {suffix}
    </span>
  );
}

export function KpiCard({ label, value, sub, href, hint, children, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; href?: string; hint?: string; children?: React.ReactNode; className?: string }) {
  const body = (
    <div className={cn("h-full rounded-lg border border-border bg-surface p-4 transition-colors", href && "hover:border-primary/40 hover:bg-primary-soft/30", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted">{label}</p>
        {hint && (
          <Tip content={hint}>
            <Info className="size-3.5 cursor-help text-muted" aria-label="Açıklama" />
          </Tip>
        )}
      </div>
      <div className="num mt-2 text-2xl font-semibold tracking-tight text-text">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
      {children}
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}
