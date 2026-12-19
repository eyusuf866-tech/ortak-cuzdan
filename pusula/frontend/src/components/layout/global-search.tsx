"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { api } from "@/lib/api";
import { useDebounced } from "@/lib/use-api";
import { cn } from "@/lib/utils";

type Hit = { id: string; full_name: string; student_no: string | null; center: string | null; group: string | null; class: string | null };

export function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [hits, setHits] = React.useState<Hit[]>([]);
  const [active, setActive] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const dq = useDebounced(q, 180);
  const ref = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  React.useEffect(() => {
    if (dq.trim().length < 2) return;
    let alive = true;
    api<Hit[]>("/students/search", { query: { q: dq.trim() } })
      .then((r) => {
        if (!alive) return;
        setHits(r);
        setActive(0);
      })
      .catch(() => {
        if (alive) setHits([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [dq]);

  const go = (h: Hit) => {
    setOpen(false);
    setQ("");
    router.push(`/ogrenciler/${h.id}`);
  };

  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          if (e.target.value.trim().length >= 2) setLoading(true);
          else setHits([]);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          }
          if (e.key === "Enter" && hits[active]) go(hits[active]);
          if (e.key === "Escape") {
            setOpen(false);
            ref.current?.blur();
          }
        }}
        placeholder="Öğrenci ara (ad, numara)…"
        aria-label="Öğrenci ara"
        className="h-9 w-full rounded-md border border-border bg-surface-2 pl-8 pr-14 text-sm placeholder:text-muted focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/15"
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-controls="global-search-list"
      />
      <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-surface px-1.5 text-[10px] text-muted sm:block">Ctrl K</kbd>
      {open && dq.trim().length >= 2 && (
        <div id="global-search-list" role="listbox" className="absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-md border border-border bg-surface shadow-lg">
          {loading && hits.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted">Aranıyor…</p>
          ) : hits.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted">“{dq}” için öğrenci bulunamadı.</p>
          ) : (
            hits.map((h, i) => (
              <button
                key={h.id}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(h)}
                onMouseEnter={() => setActive(i)}
                className={cn("flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm cursor-pointer", i === active && "bg-surface-2")}
              >
                <span className="font-medium">{h.full_name}</span>
                <span className="truncate text-xs text-muted">{[h.center, h.group, h.class].filter(Boolean).join(" · ")}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
