"use client";

import * as React from "react";

import * as S from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

export function Switch({ checked, onCheckedChange, id, disabled, label }: { checked: boolean; onCheckedChange: (v: boolean) => void; id?: string; disabled?: boolean; label?: string }) {
  const auto = React.useId();
  const sid = id || auto;
  const root = (
    <S.Root
      id={sid}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      className={cn("relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-50", checked ? "bg-primary" : "bg-border")}
    >
      <S.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]" />
    </S.Root>
  );
  if (!label) return root;
  return (
    <div className="flex items-start gap-2.5">
      <div className="pt-0.5">{root}</div>
      <label htmlFor={sid} className="cursor-pointer text-sm">{label}</label>
    </div>
  );
}
