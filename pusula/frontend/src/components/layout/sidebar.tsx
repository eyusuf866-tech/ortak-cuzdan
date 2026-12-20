"use client";

import { ChevronsLeft, ChevronsRight, Compass } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tip } from "@/components/ui/tooltip";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { NAV } from "./nav";
import { VersionTag } from "./version";

export function Sidebar({ collapsed, onToggle, mobileOpen, onClose }: { collapsed: boolean; onToggle: () => void; mobileOpen: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const { can } = useSession();
  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex flex-col border-r border-border bg-surface transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          collapsed ? "w-[64px]" : "w-60",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
        aria-label="Ana menü"
      >
        <div className={cn("flex h-14 items-center gap-2 border-b border-border px-4", collapsed && "justify-center px-0")}>
          <div className="flex size-7 items-center justify-center rounded-md bg-primary text-white dark:text-[#0b0f17]">
            <Compass className="size-4" />
          </div>
          {!collapsed && (
            <div className="leading-tight">
              <p className="text-sm font-semibold tracking-wide">PUSULA</p>
              <p className="text-[10px] text-muted">Akademik Gelişim ve Rehberlik</p>
            </div>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3">
          {NAV.map((sec) => {
            const items = sec.items.filter((i) => (i.perm ? can(i.perm) : i.anyPerm ? i.anyPerm.some(can) : true));
            if (!items.length) return null;
            return (
              <div key={sec.section} className="mb-4">
                {!collapsed && <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted/80">{sec.section}</p>}
                {items.map((i) => {
                  const active = i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(i.href + "/");
                  const link = (
                    <Link
                      key={i.href}
                      href={i.href}
                      onClick={onClose}
                      className={cn(
                        "mb-0.5 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-text",
                        active && "bg-primary-soft font-medium text-primary hover:bg-primary-soft hover:text-primary",
                        collapsed && "justify-center",
                      )}
                      aria-current={active ? "page" : undefined}
                    >
                      <i.icon className="size-4 shrink-0" />
                      {!collapsed && <span className="truncate">{i.label}</span>}
                    </Link>
                  );
                  return collapsed ? (
                    <Tip key={i.href} content={i.label} side="right">
                      {link}
                    </Tip>
                  ) : (
                    link
                  );
                })}
              </div>
            );
          })}
        </nav>
        <VersionTag compact={collapsed} className={cn("border-t border-border px-4 py-2", collapsed && "px-0 text-center")} />
        <button
          onClick={onToggle}
          className="hidden h-10 items-center justify-center gap-2 border-t border-border text-xs text-muted hover:bg-surface-2 hover:text-text lg:flex cursor-pointer"
          aria-label={collapsed ? "Menüyü genişlet" : "Menüyü daralt"}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : (<><ChevronsLeft className="size-4" /> Daralt</>)}
        </button>
      </aside>
    </>
  );
}
