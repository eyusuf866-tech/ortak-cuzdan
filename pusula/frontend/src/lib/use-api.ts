"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, buildUrl } from "./api";

type Query = Record<string, string | number | boolean | null | undefined>;

/** Basit veri getirme kancası: yükleniyor / hata / yeniden yükle. */
export function useApi<T>(path: string | null, query?: Query) {
  const key = path ? buildUrl(path, query) : null;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(!!key);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!key) return;
    const my = ++seq.current;
    setLoading(true);
    try {
      const d = await api<T>(key);
      if (my === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (my === seq.current) setError(e instanceof ApiError ? e : new ApiError(0, "Beklenmeyen hata"));
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return { data, error, loading, reload: load, setData };
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
