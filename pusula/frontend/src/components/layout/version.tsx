"use client";

import * as React from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type V = { version: string | null; commit: string | null; date: string | null };

/** Sitenin hangi sürümle çalıştığını gösterir; her güncellemede numara artar. */
export function VersionTag({ className, compact = false }: { className?: string; compact?: boolean }) {
  const [v, setV] = React.useState<V | null>(null);
  React.useEffect(() => {
    api<V>("/version").then(setV).catch(() => setV({ version: null, commit: null, date: null }));
  }, []);
  if (!v) return null;
  const label = v.version ? `Alfa v${v.version}` : "Alfa (geliştirme)";
  const detail = [v.date, v.commit].filter(Boolean).join(" · ");
  return (
    <p className={cn("text-[10px] leading-tight text-muted", className)} title={detail ? `${label} · ${detail}` : label}>
      {compact ? (v.version ? `v${v.version}` : "dev") : label}
      {!compact && v.date && <span className="block opacity-80">{v.date}</span>}
    </p>
  );
}
