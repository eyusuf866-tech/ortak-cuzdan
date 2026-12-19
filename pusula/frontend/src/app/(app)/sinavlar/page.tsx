"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { PageHeader } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { columnHelper, DataTable, trSort } from "@/components/ui/data-table";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Segmented } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { fmt, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

export type ExamRow = {
  id: string; name: string; exam_type: string; exam_type_id: number; publisher: string | null; academic_year: string; center: string; center_id: number;
  group: string | null; exam_date: string; n?: number; mean?: number | null; score_mean?: number | null; has_expected_list: boolean; deleted_at: string | null;
  subjects: { code: string; name: string; question_count: number }[];
};

const h = columnHelper<ExamRow>();
const columns = [
  h.accessor("exam_date", { header: "Tarih", meta: { label: "Tarih" }, cell: (c) => fmtDate(c.getValue()) }),
  h.accessor("name", { header: "Sınav", sortFn: trSort, meta: { label: "Sınav", hideable: false }, cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  h.accessor("exam_type", { header: "Tür", meta: { label: "Tür" }, cell: (c) => <Badge tone="outline">{c.getValue()}</Badge> }),
  h.accessor("center", { header: "Merkez", sortFn: trSort, meta: { label: "Merkez" } }),
  h.accessor("group", { header: "Grup", meta: { label: "Grup" }, cell: (c) => c.getValue() || "—" }),
  h.accessor("publisher", { header: "Yayınevi", meta: { label: "Yayınevi" }, cell: (c) => c.getValue() || "—" }),
  h.accessor((r) => r.n ?? 0, { id: "n", header: "Katılımcı", meta: { label: "Katılımcı", align: "right" } }),
  h.accessor((r) => r.mean ?? undefined, { id: "mean", header: "Ort. net", sortUndefined: "last", meta: { label: "Ortalama net", align: "right" }, cell: (c) => <b>{fmt(c.getValue() ?? null)}</b> }),
  h.accessor((r) => r.score_mean ?? undefined, { id: "score_mean", header: "Ort. puan", sortUndefined: "last", meta: { label: "Ortalama puan", align: "right" }, cell: (c) => fmt(c.getValue() ?? null) }),
  h.accessor("has_expected_list", { header: "Katılım listesi", meta: { label: "Katılım listesi" }, cell: (c) => (c.getValue() ? <Badge tone="success">Var</Badge> : <span className="text-muted">Yok</span>) }),
];

export default function ExamsPage() {
  const { filters, can } = useSession();
  const router = useRouter();
  const [view, setView] = React.useState<"active" | "deleted">("active");
  const q = useApi<ExamRow[]>("/exams", { exam_type_id: filters.examTypeId, center_id: filters.centerId, academic_year_id: filters.yearId, deleted: view === "deleted" || undefined });
  return (
    <div>
      <PageHeader
        title="Sınavlar"
        description="Seçili yıl, merkez ve sınav türündeki denemeler. Farklı sınav türleri birlikte gösterilmez."
        actions={
          <div className="flex gap-2">
            {can("exams.manage") && <Segmented value={view} onChange={setView} options={[{ value: "active", label: "Aktif" }, { value: "deleted", label: "Silinenler" }]} />}
            {can("imports.manage") && <Button asChild><Link href="/yukle"><Upload className="size-4" /> Sınav yükle</Link></Button>}
          </div>
        }
      />
      {q.loading ? (
        <Skeleton className="h-96" />
      ) : q.error ? (
        <ErrorState message={q.error.message} onRetry={q.reload} />
      ) : !q.data?.length ? (
        <Card><EmptyState title={view === "deleted" ? "Silinmiş sınav yok" : "Bu filtrelerde sınav yok"} description={view === "active" ? "Üst çubuktan yıl, merkez veya sınav türünü değiştirin ya da yeni sınav yükleyin." : undefined} /></Card>
      ) : (
        <DataTable data={q.data} columns={columns} initialSorting={[{ id: "exam_date", desc: true }]} onRowClick={(r) => router.push(`/sinavlar/${r.id}`)} getRowId={(r) => r.id} />
      )}
    </div>
  );
}
