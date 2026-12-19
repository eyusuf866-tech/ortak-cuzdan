"use client";

import { Download, FileSpreadsheet, Plus, Search, Users, X } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Sparkline } from "@/components/charts";
import { PageHeader } from "@/components/layout/app-shell";
import { AlertDot, ALERT_LABEL, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { columnHelper, DataTable, trSort } from "@/components/ui/data-table";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Delta } from "@/components/ui/stat";
import { downloadUrl } from "@/lib/api";
import { fmt, fmtDate, foldTr } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { StudentCreateDialog, StudentImportDialog } from "./dialogs";

export type StudentRow = {
  id: string;
  full_name: string;
  student_no: string | null;
  center: string | null;
  center_id: number | null;
  group: string | null;
  group_id: number | null;
  class: string | null;
  class_id: number | null;
  field: string | null;
  advisor: string | null;
  exam_count: number;
  last_net: number | null;
  mean_net: number | null;
  max_net: number | null;
  last_score: number | null;
  change: number | null;
  change_total: number | null;
  trend: "up" | "down" | "stable" | null;
  sparkline: number[];
  last_exam_date: string | null;
  alert_level: string | null;
  guidance_status: "takip_gerekli" | "gorusuldu" | "normal";
  attended_last: boolean | null;
};
type ListResp = { exam_type: { id: number; code: string; name: string }; last_exam: { id: string; name: string; date: string } | null; students: StudentRow[] };

const TREND = { up: "Yükseliyor", down: "Düşüyor", stable: "Durağan" } as const;
const GUIDANCE = { takip_gerekli: "Takip gerekli", gorusuldu: "Görüşüldü", normal: "Normal" } as const;

const h = columnHelper<StudentRow>();
const nullsLast = { sortUndefined: "last" as const };
const num = (v: number | null) => (v === null ? undefined : v);

const columns = [
  h.accessor("full_name", {
    header: "Ad soyad",
    sortFn: trSort,
    meta: { label: "Ad soyad", hideable: false },
    cell: (c) => (
      <span className="flex items-center gap-2 font-medium">
        <AlertDot level={c.row.original.alert_level} />
        {c.getValue()}
      </span>
    ),
  }),
  h.accessor("student_no", { header: "Öğrenci no", meta: { label: "Öğrenci no" }, cell: (c) => <span className="num text-muted">{c.getValue() || "—"}</span> }),
  h.accessor("center", { header: "Merkez", sortFn: trSort, meta: { label: "Merkez" }, cell: (c) => c.getValue() || "—" }),
  h.accessor("group", { header: "Grup", sortFn: trSort, meta: { label: "Grup" }, cell: (c) => c.getValue() || "—" }),
  h.accessor("class", { header: "Sınıf", sortFn: trSort, meta: { label: "Sınıf" }, cell: (c) => c.getValue() || "—" }),
  h.accessor((r) => num(r.last_net), { id: "last_net", header: "Son net", ...nullsLast, meta: { label: "Son net", align: "right" }, cell: (c) => <b>{fmt(c.getValue() ?? null)}</b> }),
  h.accessor((r) => num(r.last_score), { id: "last_score", header: "Son puan", ...nullsLast, meta: { label: "Son puan", align: "right" }, cell: (c) => fmt(c.getValue() ?? null) }),
  h.accessor((r) => num(r.mean_net), { id: "mean_net", header: "Ort. net", ...nullsLast, meta: { label: "Ortalama net", align: "right" }, cell: (c) => fmt(c.getValue() ?? null) }),
  h.accessor((r) => num(r.change), { id: "change", header: "Son değişim", ...nullsLast, meta: { label: "Son değişim", align: "right" }, cell: (c) => <Delta value={c.getValue() ?? null} /> }),
  h.accessor((r) => num(r.change_total), { id: "change_total", header: "İlk→son", ...nullsLast, meta: { label: "İlk sınavdan değişim", align: "right" }, cell: (c) => <Delta value={c.getValue() ?? null} /> }),
  h.display({ id: "spark", header: "Gidişat", meta: { label: "Gidişat grafiği" }, cell: (c) => <Sparkline values={c.row.original.sparkline} /> }),
  h.accessor("exam_count", { header: "Sınav", meta: { label: "Sınav sayısı", align: "right" } }),
  h.accessor((r) => (r.attended_last === null ? undefined : r.attended_last ? 1 : 0), {
    id: "attended",
    header: "Son sınav",
    ...nullsLast,
    meta: { label: "Son sınava katılım" },
    cell: (c) => (c.getValue() === undefined ? <span className="text-muted">—</span> : c.getValue() ? <Badge tone="success">Girdi</Badge> : <Badge tone="neutral">Girmedi</Badge>),
  }),
  h.accessor((r) => ({ red: 0, orange: 1, yellow: 2, green: 3 })[r.alert_level ?? ""] ?? undefined, {
    id: "alert",
    header: "Uyarı",
    ...nullsLast,
    meta: { label: "Uyarı seviyesi" },
    cell: (c) => {
      const l = c.row.original.alert_level;
      return l ? <span className="inline-flex items-center gap-1.5 text-xs"><AlertDot level={l} />{ALERT_LABEL[l]}</span> : <span className="text-muted">—</span>;
    },
  }),
  h.accessor("guidance_status", {
    header: "Rehberlik",
    meta: { label: "Rehberlik durumu" },
    cell: (c) => {
      const v = c.getValue();
      return <Badge tone={v === "takip_gerekli" ? "danger" : v === "gorusuldu" ? "success" : "neutral"}>{GUIDANCE[v]}</Badge>;
    },
  }),
  h.accessor("advisor", { header: "Danışman", sortFn: trSort, meta: { label: "Danışman" }, cell: (c) => c.getValue() || <span className="text-muted">—</span> }),
  h.accessor("last_exam_date", { header: "Son sınav tarihi", meta: { label: "Son sınav tarihi" }, cell: (c) => fmtDate(c.getValue()) }),
];

type LocalFilters = { q: string; group: string; cls: string; trend: string; participation: string; alert: string; guidance: string; netMin: string; netMax: string; status: string };
const EMPTY: LocalFilters = { q: "", group: "", cls: "", trend: "", participation: "", alert: "", guidance: "", netMin: "", netMax: "", status: "active" };

export default function StudentsPage() {
  const router = useRouter();
  const { filters, meta, can } = useSession();
  const [f, setF] = React.useState<LocalFilters>(EMPTY);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [importOpen, setImportOpen] = React.useState(false);
  React.useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const init: Partial<LocalFilters> = {};
    for (const k of ["trend", "alert", "guidance", "participation"] as const) if (sp.get(k)) init[k] = sp.get(k)!;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Object.keys(init).length) setF((p) => ({ ...p, ...init }));
  }, []);
  const { data, error, loading, reload } = useApi<ListResp>("/students", {
    exam_type_id: filters.examTypeId,
    center_id: filters.centerId,
    academic_year_id: filters.yearId,
    status: f.status,
  });

  const rows = React.useMemo(() => {
    const all = data?.students ?? [];
    const q = foldTr(f.q);
    const min = f.netMin ? Number(f.netMin.replace(",", ".")) : null;
    const max = f.netMax ? Number(f.netMax.replace(",", ".")) : null;
    return all.filter((s) => {
      if (q && !foldTr(`${s.full_name} ${s.student_no ?? ""} ${s.class ?? ""} ${s.group ?? ""}`).includes(q)) return false;
      if (f.group && String(s.group_id) !== f.group) return false;
      if (f.cls && String(s.class_id) !== f.cls) return false;
      if (f.trend && s.trend !== f.trend) return false;
      if (f.participation === "attended" && s.attended_last !== true) return false;
      if (f.participation === "absent" && s.attended_last !== false) return false;
      if (f.alert === "any" && !s.alert_level) return false;
      if (f.alert && f.alert !== "any" && s.alert_level !== f.alert) return false;
      if (f.guidance && s.guidance_status !== f.guidance) return false;
      if (min !== null && (s.last_net === null || s.last_net < min)) return false;
      if (max !== null && (s.last_net === null || s.last_net > max)) return false;
      return true;
    });
  }, [data, f]);

  const classes = meta.classes.filter((c) => (!filters.centerId || c.center_id === filters.centerId) && (!filters.yearId || c.academic_year_id === filters.yearId));
  const active = Object.entries(f).filter(([k, v]) => v && k !== "status" && k !== "q").length;
  const set = (p: Partial<LocalFilters>) => setF((x) => ({ ...x, ...p }));

  return (
    <div>
      <PageHeader
        title="Öğrenciler"
        description={data ? `${data.exam_type.name} sonuçlarına göre · ${rows.length} / ${data.students.length} öğrenci${data.last_exam ? ` · son sınav: ${data.last_exam.name}` : ""}` : "Yükleniyor…"}
        actions={
          <>
            {can("reports.create") && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadUrl("/students/export.xlsx", {
                    exam_type_id: filters.examTypeId,
                    center_id: filters.centerId,
                    academic_year_id: filters.yearId,
                    status: f.status,
                    q: f.q,
                    group_id: f.group,
                    class_id: f.cls,
                    trend: f.trend,
                    participation: f.participation,
                    alert_level: f.alert,
                    guidance: f.guidance,
                    net_min: f.netMin.replace(",", "."),
                    net_max: f.netMax.replace(",", "."),
                  })
                }
              >
                <Download /> Excel
              </Button>
            )}
            {can("students.edit") && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
                  <FileSpreadsheet /> Excel ile aktar
                </Button>
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus /> Öğrenci ekle
                </Button>
              </>
            )}
          </>
        }
      />
      {error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !data ? (
        <div className="space-y-2">
          <Skeleton className="h-10" />
          {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-11" />)}
        </div>
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(r) => r.id}
          initialSorting={[{ id: "full_name", desc: false }]}
          initialHidden={{ student_no: false, change_total: false, advisor: false, last_exam_date: false, center: !!filters.centerId ? false : true }}
          onRowClick={(r) => router.push(`/ogrenciler/${r.id}`)}
          maxHeight="calc(100vh - 290px)"
          empty={
            <EmptyState
              icon={Users}
              title={data.students.length ? "Filtrelere uyan öğrenci yok" : "Henüz öğrenci yok"}
              description={data.students.length ? "Filtreleri temizleyerek tekrar deneyin." : "Öğrenciler sınav PDF'i yüklendiğinde ya da Excel ile aktarıldığında oluşur."}
            />
          }
          toolbar={
            <>
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <Input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Ad, numara, sınıf…" className="h-8 pl-8 text-[13px]" aria-label="Listede ara" />
              </div>
              <Select className="h-8 w-auto text-[13px]" value={f.group} onChange={(e) => set({ group: e.target.value })} aria-label="Grup">
                <option value="">Tüm gruplar</option>
                {meta.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </Select>
              <Select className="h-8 w-auto text-[13px]" value={f.cls} onChange={(e) => set({ cls: e.target.value })} aria-label="Sınıf">
                <option value="">Tüm sınıflar</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select className="h-8 w-auto text-[13px]" value={f.trend} onChange={(e) => set({ trend: e.target.value })} aria-label="Gelişim">
                <option value="">Tüm gelişim</option>
                {Object.entries(TREND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Select className="h-8 w-auto text-[13px]" value={f.participation} onChange={(e) => set({ participation: e.target.value })} aria-label="Katılım">
                <option value="">Katılım: tümü</option>
                <option value="attended">Son sınava girdi</option>
                <option value="absent">Son sınava girmedi</option>
              </Select>
              <Select className="h-8 w-auto text-[13px]" value={f.alert} onChange={(e) => set({ alert: e.target.value })} aria-label="Uyarı">
                <option value="">Uyarı: tümü</option>
                <option value="any">Uyarısı olan</option>
                {Object.entries(ALERT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Select className="h-8 w-auto text-[13px]" value={f.guidance} onChange={(e) => set({ guidance: e.target.value })} aria-label="Rehberlik">
                <option value="">Rehberlik: tümü</option>
                {Object.entries(GUIDANCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <div className="flex items-center gap-1">
                <Input className="h-8 w-20 text-[13px]" placeholder="Net ≥" value={f.netMin} onChange={(e) => set({ netMin: e.target.value })} aria-label="En az net" inputMode="decimal" />
                <Input className="h-8 w-20 text-[13px]" placeholder="Net ≤" value={f.netMax} onChange={(e) => set({ netMax: e.target.value })} aria-label="En çok net" inputMode="decimal" />
              </div>
              {can("students.delete") && (
                <Select className="h-8 w-auto text-[13px]" value={f.status} onChange={(e) => set({ status: e.target.value })} aria-label="Durum">
                  <option value="active">Aktif</option>
                  <option value="all">Aktif + pasif</option>
                  <option value="deleted">Silinenler</option>
                </Select>
              )}
              {(active > 0 || f.q) && (
                <Button variant="ghost" size="sm" onClick={() => setF({ ...EMPTY, status: f.status })}>
                  <X /> Temizle
                </Button>
              )}
              {loading && <span className="text-xs text-muted">Güncelleniyor…</span>}
            </>
          }
        />
      )}
      <StudentCreateDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(id) => router.push(`/ogrenciler/${id}`)} />
      <StudentImportDialog open={importOpen} onOpenChange={setImportOpen} onDone={reload} />
    </div>
  );
}
