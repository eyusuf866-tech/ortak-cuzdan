"use client";

import * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SessionProvider } from "@/lib/session";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";

function ShellSkeleton() {
  return (
    <div className="flex min-h-screen">
      <div className="hidden w-60 border-r border-border bg-surface lg:block" />
      <div className="flex-1 p-6">
        <Skeleton className="mb-6 h-9 w-80" />
        <Skeleton className="h-64" />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobile, setMobile] = React.useState(false);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(window.localStorage.getItem("pusula.sidebar") === "1");
  }, []);
  const toggle = () =>
    setCollapsed((c) => {
      window.localStorage.setItem("pusula.sidebar", c ? "0" : "1");
      return !c;
    });
  return (
    <SessionProvider fallback={<ShellSkeleton />}>
      <div className="flex min-h-screen">
        <Sidebar collapsed={collapsed} onToggle={toggle} mobileOpen={mobile} onClose={() => setMobile(false)} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onMenu={() => setMobile(true)} />
          <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-6 lg:px-8">{children}</main>
        </div>
      </div>
    </SessionProvider>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
