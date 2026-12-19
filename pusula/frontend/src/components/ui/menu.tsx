"use client";

import * as M from "@radix-ui/react-dropdown-menu";
import * as React from "react";
import { cn } from "@/lib/utils";

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;

export function MenuContent({ className, align = "end", ...p }: React.ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={6} className={cn("z-50 min-w-48 rounded-md border border-border bg-surface p-1 shadow-lg", className)} {...p} />
    </M.Portal>
  );
}
export function MenuItem({ className, ...p }: React.ComponentProps<typeof M.Item>) {
  return (
    <M.Item
      className={cn("flex cursor-pointer select-none items-center gap-2 rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted", className)}
      {...p}
    />
  );
}
export function MenuCheckbox({ className, children, ...p }: React.ComponentProps<typeof M.CheckboxItem>) {
  return (
    <M.CheckboxItem className={cn("flex cursor-pointer select-none items-center gap-2 rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2", className)} {...p}>
      <span className="flex size-4 items-center justify-center rounded border border-border">
        <M.ItemIndicator>
          <span className="block size-2 rounded-sm bg-primary" />
        </M.ItemIndicator>
      </span>
      {children}
    </M.CheckboxItem>
  );
}
export function MenuSeparator() {
  return <M.Separator className="my-1 h-px bg-border" />;
}
export function MenuLabel({ className, ...p }: React.ComponentProps<typeof M.Label>) {
  return <M.Label className={cn("px-2 py-1 text-xs text-muted", className)} {...p} />;
}
