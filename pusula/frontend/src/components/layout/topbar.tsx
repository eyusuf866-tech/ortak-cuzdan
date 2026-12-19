"use client";

import { Bell, KeyRound, LogOut, Menu as MenuIcon, Moon, Sun, Upload } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import * as React from "react";
import { AlertDot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { GlobalSearch } from "./global-search";

type AlertSummary = { unreviewed: number; by_level: Record<string, number>; latest: { id: number; level: string; title: string; student_id: string; student: string }[] };

const sel = "h-9 rounded-md border border-border bg-surface px-2 text-xs text-text focus:border-primary focus:outline-none cursor-pointer";

export function Topbar({ onMenu }: { onMenu: () => void }) {
  const { me, meta, filters, setFilters, can, logout } = useSession();
  const { resolvedTheme, setTheme } = useTheme();
  const alerts = useApi<AlertSummary>(can("alerts.manage") ? "/alerts/summary" : null);
  React.useEffect(() => {
    const t = setInterval(() => alerts.reload(), 120_000);
    return () => clearInterval(t);
  }, [alerts]);

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur">
      <button className="rounded-md p-1.5 text-muted hover:bg-surface-2 lg:hidden" onClick={onMenu} aria-label="Menüyü aç">
        <MenuIcon className="size-5" />
      </button>
      <GlobalSearch />
      <div className="ml-auto flex items-center gap-2">
        <div className="hidden items-center gap-2 xl:flex">
          <select aria-label="Eğitim yılı" className={sel} value={filters.yearId ?? ""} onChange={(e) => setFilters({ yearId: Number(e.target.value) || null })}>
            {meta.academic_years.map((y) => (
              <option key={y.id} value={y.id}>
                {y.name}
                {y.is_current ? " (güncel)" : ""}
              </option>
            ))}
          </select>
          <select aria-label="Merkez" className={sel} value={filters.centerId ?? ""} onChange={(e) => setFilters({ centerId: Number(e.target.value) || null })}>
            {meta.centers.length > 1 && <option value="">Tüm merkezler</option>}
            {meta.centers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.short_name || c.name}
              </option>
            ))}
          </select>
          <select aria-label="Sınav türü" className={sel} value={filters.examTypeId ?? ""} onChange={(e) => setFilters({ examTypeId: Number(e.target.value) || null })}>
            {meta.exam_types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        {can("alerts.manage") && (
          <Menu>
            <MenuTrigger asChild>
              <button className="relative rounded-md p-2 text-muted hover:bg-surface-2 hover:text-text cursor-pointer" aria-label="Bildirimler">
                <Bell className="size-4" />
                {!!alerts.data?.unreviewed && (
                  <span className="num absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white">
                    {alerts.data.unreviewed > 99 ? "99+" : alerts.data.unreviewed}
                  </span>
                )}
              </button>
            </MenuTrigger>
            <MenuContent className="w-80">
              <MenuLabel>İncelenmemiş uyarılar</MenuLabel>
              {!alerts.data?.latest.length ? (
                <p className="px-2 py-3 text-xs text-muted">İncelenmeyi bekleyen uyarı yok.</p>
              ) : (
                alerts.data.latest.map((a) => (
                  <MenuItem key={a.id} asChild>
                    <Link href={`/ogrenciler/${a.student_id}?tab=uyarilar`} className="items-start">
                      <span className="mt-1.5">
                        <AlertDot level={a.level} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{a.student}</span>
                        <span className="block truncate text-xs text-muted">{a.title}</span>
                      </span>
                    </Link>
                  </MenuItem>
                ))
              )}
              <MenuSeparator />
              <MenuItem asChild>
                <Link href="/uyarilar" className="justify-center text-primary">
                  Tüm uyarıları gör
                </Link>
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
        <button
          className="rounded-md p-2 text-muted hover:bg-surface-2 hover:text-text cursor-pointer"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          aria-label="Tema değiştir"
        >
          {resolvedTheme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        {can("imports.manage") && (
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <Link href="/yukle">
              <Upload /> Yeni sınav yükle
            </Link>
          </Button>
        )}
        <Menu>
          <MenuTrigger asChild>
            <button className="flex items-center gap-2 rounded-md py-1 pl-1 pr-2 hover:bg-surface-2 cursor-pointer" aria-label="Profil">
              <span className="flex size-7 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                {me.full_name
                  .split(" ")
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join("")
                  .toLocaleUpperCase("tr-TR")}
              </span>
              <span className="hidden text-left leading-tight md:block">
                <span className="block max-w-36 truncate text-xs font-medium">{me.full_name}</span>
                <span className="block text-[10px] text-muted">{me.role_name}</span>
              </span>
            </button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>{me.email}</MenuLabel>
            <MenuItem asChild>
              <Link href="/profil">
                <KeyRound /> Parola değiştir
              </Link>
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => logout()}>
              <LogOut /> Çıkış yap
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </header>
  );
}
