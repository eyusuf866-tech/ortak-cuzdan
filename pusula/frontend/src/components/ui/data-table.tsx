"use client";

import {
  columnVisibilityFeature,
  createColumnHelper,
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type SortingState,
  type ColumnVisibilityState,
  type RowData,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, Columns3 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Menu, MenuCheckbox, MenuContent, MenuLabel, MenuTrigger } from "./menu";

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TFeatures, TData, TValue> {
    label?: string;
    align?: "left" | "right" | "center";
    className?: string;
    hideable?: boolean;
  }
}

export const tableFeat = tableFeatures({
  rowSortingFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, text: sortFn_text, datetime: sortFn_datetime },
});
export type TF = typeof tableFeat;
export type Col<T extends RowData> = ColumnDef<TF, T, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export function columnHelper<T extends RowData>() {
  return createColumnHelper<TF, T>();
}

const collator = new Intl.Collator("tr-TR", { sensitivity: "base", numeric: true });
/** Türkçe alfabeye göre sıralama */
export const trSort = (a: { getValue: (id: string) => unknown }, b: { getValue: (id: string) => unknown }, id: string) =>
  collator.compare(String(a.getValue(id) ?? ""), String(b.getValue(id) ?? ""));

export function DataTable<T extends RowData>({
  data,
  columns,
  initialSorting = [],
  initialHidden = {},
  onRowClick,
  rowClassName,
  empty,
  toolbar,
  maxHeight,
  dense,
  getRowId,
}: {
  data: T[];
  columns: Col<T>[];
  initialSorting?: SortingState;
  initialHidden?: ColumnVisibilityState;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  empty?: React.ReactNode;
  toolbar?: React.ReactNode;
  maxHeight?: string;
  dense?: boolean;
  getRowId?: (row: T, index: number) => string;
}) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSorting);
  const [visibility, setVisibility] = React.useState<ColumnVisibilityState>(initialHidden);
  const table = useTable({
    features: tableFeat,
    columns,
    data,
    getRowId,
    state: { sorting, columnVisibility: visibility },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setVisibility,
  });
  const hideable = table.getAllLeafColumns().filter((c) => c.columnDef.meta?.hideable !== false && c.columnDef.meta?.label);
  const rows = table.getRowModel().rows;
  return (
    <div>
      {(toolbar || hideable.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">{toolbar}</div>
          {hideable.length > 0 && (
            <Menu>
              <MenuTrigger asChild>
                <Button variant="secondary" size="sm">
                  <Columns3 /> Sütunlar
                </Button>
              </MenuTrigger>
              <MenuContent className="max-h-80 overflow-y-auto">
                <MenuLabel>Görünen sütunlar</MenuLabel>
                {hideable.map((c) => (
                  <MenuCheckbox key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)} onSelect={(e) => e.preventDefault()}>
                    {c.columnDef.meta?.label}
                  </MenuCheckbox>
                ))}
              </MenuContent>
            </Menu>
          )}
        </div>
      )}
      <div className="overflow-auto rounded-lg border border-border bg-surface" style={maxHeight ? { maxHeight } : undefined}>
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-surface-2">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const meta = h.column.columnDef.meta;
                  const sorted = h.column.getIsSorted();
                  const can = h.column.getCanSort();
                  return (
                    <th
                      key={h.id}
                      className={cn(
                        "whitespace-nowrap border-b border-border px-3 py-2 text-left text-xs font-medium text-muted",
                        meta?.align === "right" && "text-right",
                        meta?.align === "center" && "text-center",
                        meta?.className,
                      )}
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    >
                      {h.isPlaceholder ? null : can ? (
                        <button
                          type="button"
                          onClick={h.column.getToggleSortingHandler()}
                          className={cn("inline-flex items-center gap-1 hover:text-text cursor-pointer", meta?.align === "right" && "flex-row-reverse")}
                        >
                          <table.FlexRender header={h} />
                          {sorted === "asc" ? <ArrowUp className="size-3" /> : sorted === "desc" ? <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-40" />}
                        </button>
                      ) : (
                        <table.FlexRender header={h} />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={table.getVisibleLeafColumns().length} className="px-3 py-2">
                  {empty || <p className="py-8 text-center text-sm text-muted">Kayıt bulunamadı.</p>}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(row.original) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  className={cn("border-b border-border last:border-0", onRowClick && "cursor-pointer hover:bg-surface-2/70 focus:bg-surface-2", rowClassName?.(row.original))}
                >
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta;
                    return (
                      <td
                        key={cell.id}
                        className={cn(dense ? "px-3 py-1.5" : "px-3 py-2.5", "whitespace-nowrap", meta?.align === "right" && "num text-right", meta?.align === "center" && "text-center", meta?.className)}
                      >
                        <table.FlexRender cell={cell} />
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
