"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { api } from "./api";
import type { Me, Meta } from "./types";

export type Filters = { yearId: number | null; centerId: number | null; examTypeId: number | null };

type Ctx = {
  me: Me;
  meta: Meta;
  can: (perm: string) => boolean;
  filters: Filters;
  setFilters: (f: Partial<Filters>) => void;
  reloadMeta: () => Promise<void>;
  logout: () => Promise<void>;
};

const SessionContext = React.createContext<Ctx | null>(null);

export function useSession(): Ctx {
  const c = React.useContext(SessionContext);
  if (!c) throw new Error("useSession bir SessionProvider içinde kullanılmalı");
  return c;
}

const KEY = "pusula.filters";

function readFilters(): Filters {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* yok say */
  }
  return { yearId: null, centerId: null, examTypeId: null };
}

export function SessionProvider({ children, fallback }: { children: React.ReactNode; fallback: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = React.useState<Me | null>(null);
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [filters, setF] = React.useState<Filters>({ yearId: null, centerId: null, examTypeId: null });

  const reloadMeta = React.useCallback(async () => {
    setMeta(await api<Meta>("/meta"));
  }, []);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [m, mt] = await Promise.all([api<Me>("/auth/me"), api<Meta>("/meta")]);
        if (!alive) return;
        const saved = readFilters();
        const year = mt.academic_years.find((y) => y.id === saved.yearId) || mt.academic_years.find((y) => y.is_current) || mt.academic_years[0];
        const center = mt.centers.find((c) => c.id === saved.centerId);
        const et = mt.exam_types.find((t) => t.id === saved.examTypeId) || mt.exam_types.find((t) => t.code === "LGS") || mt.exam_types[0];
        setF({ yearId: year?.id ?? null, centerId: center?.id ?? (mt.centers.length === 1 ? mt.centers[0].id : null), examTypeId: et?.id ?? null });
        setMe(m);
        setMeta(mt);
      } catch {
        /* 401 durumunda api() giriş sayfasına yönlendirir */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const setFilters = React.useCallback((f: Partial<Filters>) => {
    setF((prev) => {
      const next = { ...prev, ...f };
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* yok say */
      }
      return next;
    });
  }, []);

  const logout = React.useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => null);
    router.replace("/giris");
  }, [router]);

  const value = React.useMemo<Ctx | null>(() => {
    if (!me || !meta) return null;
    const perms = new Set(me.permissions);
    return { me, meta, can: (p) => perms.has(p), filters, setFilters, reloadMeta, logout };
  }, [me, meta, filters, setFilters, reloadMeta, logout]);

  if (!value) return <>{fallback}</>;
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** Seçili sınav türünü ve dersleri döndürür */
export function useExamType() {
  const { meta, filters } = useSession();
  return meta.exam_types.find((t) => t.id === filters.examTypeId) || meta.exam_types[0];
}
