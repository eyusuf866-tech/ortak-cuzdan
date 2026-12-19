"use client";

import { Download, MoreHorizontal, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { AnalysisCard, UsageNotice, type AiUsage, type Analysis } from "@/components/ai/analysis";
import { BarsChart, SERIES } from "@/components/charts";
import { PageHeader } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { columnHelper, DataTable, trSort } from "@/components/ui/data-table";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, Notice } from "@/components/ui/empty";
import { Field, Input, Select } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { PageSkeleton } from "@/components/ui/skeleton";
import { KpiCard } from "@/components/ui/stat";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ApiError, downloadUrl } from "@/lib/api";
import { fmt, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import type { ExamRow } from "../page";

type SubjVal = { correct: number | null; wrong: number | null; blank: number | null; net: number | null; percent: number | null };
type RankRow = { student_id: string; full_name: string; class: string | null; net: number | null; score: number | null; rank: number | null; percentile: number | null; z: number | null; subjects: Record<string, SubjVal> };
type SubjStat = { code: string; name: string; q: number; net: number | null; percent: number | null; correct: number | null; wrong: number | null; blank: number | null; std: number | null };
type Resp = {
  exam: ExamRow & { description: string | null; wrong_divisor: number; clamp_negative_subject_net: boolean; academic_year_id: number; class_id: number | null; grade_label: string | null };
  stats: {
    n: number; mean: number | null; median: number | null; std: number | null; min_net: number | null; max_net: number | null; score_mean: number | null; score_std: number | null;
    score_min: number | null; score_max: number | null; subjects: SubjStat[]; histogram: { label: string; count: number }[]; ranking: RankRow[];
    class_comparison: { label: string; n: number; mean: number }[]; bands: { label: string; count: number }[];
  };
  import_batch_id: string | null;
  averages_check: { label: string; pdf: string; calculated: string; ok: boolean }[] | null;
};

export default function ExamDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { can, meta } = useSession();
  const q = useApi<Resp>(`/exams/${id}`);
  const [tab, setTab] = React.useState("ozet");
  const [edit, setEdit] = React.useState(false);
  const [del, setDel] = React.useState(false);
  const [highlight, setHighlight] = React.useState<string | null>(null);

  React.useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (sp.get("ogrenci")) { setHighlight(sp.get("ogrenci")); setTab("siralama"); }
  }, []);

  if (q.loading) return <PageSkeleton />;
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />;
  const { exam: e, stats: s } = q.data!;
  const deleted = !!e.deleted_at;

  const restore = async () => {
    try {
      await api(`/exams/${id}/restore`, { method: "POST" });
      toast.success("Sınav geri yüklendi.");
      q.reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Geri yüklenemedi.");
    }
  };
  const remove = async () => {
    try {
      await api(`/exams/${id}`, { method: "DELETE" });
      toast.success("Sınav silindi (çöp kutusundan geri yüklenebilir).");
      router.push("/sinavlar");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Silinemedi.");
    }
  };

  return (
    <div>
      <PageHeader
        title={e.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="outline">{e.exam_type}</Badge>
            {fmtDate(e.exam_date)} · {e.center} · {e.academic_year}{e.group ? ` · ${e.group}` : ""}{e.publisher ? ` · ${e.publisher}` : ""}
            {deleted && <Badge tone="danger">Silinmiş</Badge>}
          </span>
        }
        actions={
          <div className="flex gap-2">
            {deleted && can("exams.manage") && <Button variant="secondary" onClick={restore}><RotateCcw className="size-4" /> Geri yükle</Button>}
            {can("reports.create") && <Button variant="secondary" onClick={() => downloadUrl(`/exams/${id}/export.xlsx`)}><Download className="size-4" /> Excel</Button>}
            {can("reports.create") && <ExamReportButton examId={id} />}
            {can("exams.manage") && !deleted && (
              <Menu>
                <MenuTrigger asChild><Button variant="secondary" size="icon" aria-label="Diğer işlemler"><MoreHorizontal className="size-4" /></Button></MenuTrigger>
                <MenuContent>
                  <MenuItem onSelect={() => setEdit(true)}>Sınav bilgilerini düzenle</MenuItem>
                  {q.data!.import_batch_id && can("imports.manage") && <MenuItem onSelect={() => router.push(`/yukle?aktarim=${q.data!.import_batch_id}`)}>Kaynak aktarımı aç</MenuItem>}
                  <MenuItem className="text-danger" onSelect={() => setDel(true)}><Trash2 className="size-4" /> Sınavı sil</MenuItem>
                </MenuContent>
              </Menu>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <KpiCard label="Katılımcı" value={s.n} sub={e.has_expected_list ? "Beklenen liste var" : "Beklenen liste yok"} />
        <KpiCard label="Ortalama net" value={fmt(s.mean)} sub={`Medyan ${fmt(s.median)}`} />
        <KpiCard label="Standart sapma" value={fmt(s.std)} />
        <KpiCard label="En yüksek / düşük net" value={<span className="text-xl">{fmt(s.max_net)} / {fmt(s.min_net)}</span>} />
        <KpiCard label="Ortalama puan" value={fmt(s.score_mean)} sub={s.score_std !== null ? `Std. ${fmt(s.score_std)}` : undefined} />
        <KpiCard label="En yüksek / düşük puan" value={<span className="text-xl">{fmt(s.score_max, 2)} / {fmt(s.score_min, 2)}</span>} />
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <TabsList>
          <TabsTrigger value="ozet">Özet</TabsTrigger>
          <TabsTrigger value="siralama">Sıralama ({s.ranking.length})</TabsTrigger>
          <TabsTrigger value="dersler">Ders analizi</TabsTrigger>
          {can("ai.use") && <TabsTrigger value="ai">Yapay zekâ analizi</TabsTrigger>}
          <TabsTrigger value="kontrol">Veri kontrolü</TabsTrigger>
        </TabsList>
        <div className="mt-4">
          <TabsContent value="ozet"><Overview data={q.data!} /></TabsContent>
          <TabsContent value="siralama"><Ranking data={q.data!} highlight={highlight} /></TabsContent>
          <TabsContent value="dersler"><Subjects data={q.data!} /></TabsContent>
          {can("ai.use") && <TabsContent value="ai"><ExamAi examId={id} centerId={e.center_id} yearId={e.academic_year_id} classes={meta?.classes ?? []} /></TabsContent>}
          <TabsContent value="kontrol"><Checks data={q.data!} /></TabsContent>
        </div>
      </Tabs>

      <EditExam open={edit} onOpenChange={setEdit} exam={e} onSaved={q.reload} />
      <ConfirmDialog open={del} onOpenChange={setDel} title="Sınav silinsin mi?" description="Sınav listelerden ve analizlerden çıkarılır; Silinenler görünümünden geri yüklenebilir. Uyarılar yeniden hesaplanır." danger confirmText="Sil" onConfirm={remove} />
    </div>
  );
}

function ExamReportButton({ examId }: { examId: string }) {
  const [busy, setBusy] = React.useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<{ url: string }>("/reports", { method: "POST", body: { kind: "exam", exam_id: examId } });
      window.open(r.url, "_blank", "noopener");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Rapor oluşturulamadı.");
    } finally {
      setBusy(false);
    }
  };
  return <Button variant="secondary" loading={busy} onClick={go}>PDF rapor</Button>;
}

function Overview({ data }: { data: Resp }) {
  const s = data.stats;
  const router = useRouter();
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader><div><CardTitle>Net dağılımı</CardTitle><CardDescription>Öğrenci sayısı, toplam net aralıklarına göre</CardDescription></div></CardHeader>
        <CardContent><BarsChart data={s.histogram} xKey="label" yKey="count" name="Öğrenci" digits={0} height={260} /></CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>Ders başarı ortalamaları</CardTitle><CardDescription>Doğru oranı (%)</CardDescription></div></CardHeader>
        <CardContent><BarsChart data={s.subjects} xKey="name" yKey="percent" name="Başarı" suffix="%" horizontal max={100} height={260} /></CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>Sınıf / grup karşılaştırması</CardTitle><CardDescription>Ortalama net; sınıf kaydı yoksa PDF'teki grup etiketi kullanılır</CardDescription></div></CardHeader>
        <CardContent>
          {s.class_comparison.length > 1 ? (
            <BarsChart data={s.class_comparison} xKey="label" yKey="mean" name="Ortalama net" height={240} refLine={s.mean !== null ? { y: s.mean, label: `Genel ${fmt(s.mean)}` } : undefined} />
          ) : <p className="py-10 text-center text-sm text-muted">Karşılaştırma için en az iki sınıf/grup gerekir.</p>}
          <ul className="mt-3 grid grid-cols-2 gap-x-6 text-xs text-muted sm:grid-cols-3">{s.class_comparison.map((c) => <li key={c.label}>{c.label}: {c.n} öğrenci</li>)}</ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>Başarı bantları</CardTitle><CardDescription>Toplam netin soru sayısına oranı</CardDescription></div></CardHeader>
        <CardContent>
          <div className="space-y-3">
            {s.bands.map((b, i) => {
              const pct = s.n ? (100 * b.count) / s.n : 0;
              return (
                <div key={b.label}>
                  <div className="mb-1 flex justify-between text-sm"><span>{b.label}</span><span className="num text-muted">{b.count} öğrenci · %{fmt(pct, 1)}</span></div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: SERIES[i] }} /></div>
                </div>
              );
            })}
          </div>
          <div className="mt-5">
            <div className="mb-1.5 text-sm font-medium">İlk 5</div>
            <ol className="space-y-1 text-sm">
              {s.ranking.slice(0, 5).map((r) => (
                <li key={r.student_id} className="flex justify-between">
                  <button className="hover:text-primary" onClick={() => router.push(`/ogrenciler/${r.student_id}`)}>{r.rank}. {r.full_name}</button>
                  <span className="num">{fmt(r.net)} net</span>
                </li>
              ))}
            </ol>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

const rh = columnHelper<RankRow>();
function Ranking({ data, highlight }: { data: Resp; highlight: string | null }) {
  const router = useRouter();
  const subs = data.stats.subjects;
  const columns = React.useMemo(() => [
    rh.accessor((r) => r.rank ?? undefined, { id: "rank", header: "Sıra", sortUndefined: "last", meta: { label: "Sıra", align: "right" } }),
    rh.accessor("full_name", { header: "Öğrenci", sortFn: trSort, meta: { label: "Öğrenci", hideable: false }, cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
    rh.accessor("class", { header: "Sınıf", meta: { label: "Sınıf" }, cell: (c) => c.getValue() || "—" }),
    ...subs.map((sj) => rh.accessor((r) => r.subjects[sj.code]?.net ?? undefined, {
      id: sj.code, header: sj.name, sortUndefined: "last", meta: { label: sj.name, align: "right" },
      cell: (c) => {
        const v = c.row.original.subjects[sj.code];
        return v ? <span title={`D ${v.correct ?? "—"} · Y ${v.wrong ?? "—"} · B ${v.blank ?? "—"}`}>{fmt(v.net)}</span> : "—";
      },
    })),
    rh.accessor((r) => r.net ?? undefined, { id: "net", header: "Net", sortUndefined: "last", meta: { label: "Toplam net", align: "right" }, cell: (c) => <b>{fmt(c.getValue() ?? null)}</b> }),
    rh.accessor((r) => r.score ?? undefined, { id: "score", header: "Puan", sortUndefined: "last", meta: { label: "Puan", align: "right" }, cell: (c) => fmt(c.getValue() ?? null, 2) }),
    rh.accessor((r) => r.percentile ?? undefined, { id: "pct", header: "Yüzdelik", sortUndefined: "last", meta: { label: "Kurum içi yüzdelik", align: "right" }, cell: (c) => fmt(c.getValue() ?? null, 1) }),
    rh.accessor((r) => r.z ?? undefined, { id: "z", header: "z", sortUndefined: "last", meta: { label: "z değeri", align: "right" }, cell: (c) => fmt(c.getValue() ?? null, 2) }),
  ], [subs]);
  if (!data.stats.ranking.length) return <EmptyState title="Görüntüleme yetkiniz olan öğrenci sonucu yok" />;
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted">Yüzdelik ve z değeri yalnızca bu sınava giren kurum öğrencileri içindir; Türkiye geneli sıralama değildir.</p>
      <DataTable data={data.stats.ranking} columns={columns} initialSorting={[{ id: "rank", desc: false }]} onRowClick={(r) => router.push(`/ogrenciler/${r.student_id}`)} getRowId={(r) => r.student_id}
        rowClassName={(r) => (r.student_id === highlight ? "bg-primary-soft" : undefined)} maxHeight="70vh" dense />
    </div>
  );
}

function Subjects({ data }: { data: Resp }) {
  const s = data.stats;
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-xs text-muted">
            <tr>
              {["Ders", "Soru", "Ort. doğru", "Ort. yanlış", "Ort. boş", "Ort. net", "Std. sapma", "Başarı %"].map((x, i) => <th key={x} className={cn("px-4 py-2 font-medium", i ? "text-right" : "text-left")}>{x}</th>)}
            </tr>
          </thead>
          <tbody>
            {s.subjects.map((x) => (
              <tr key={x.code} className="border-t border-border">
                <td className="px-4 py-2 font-medium">{x.name}</td>
                <td className="num px-4 py-2 text-right">{x.q}</td>
                <td className="num px-4 py-2 text-right">{fmt(x.correct)}</td>
                <td className="num px-4 py-2 text-right">{fmt(x.wrong)}</td>
                <td className="num px-4 py-2 text-right">{fmt(x.blank)}</td>
                <td className="num px-4 py-2 text-right font-semibold">{fmt(x.net)}</td>
                <td className="num px-4 py-2 text-right">{fmt(x.std)}</td>
                <td className="px-4 py-2 text-right">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-primary" style={{ width: `${x.percent ?? 0}%` }} /></span>
                    <span className="num w-12">%{fmt(x.percent, 1)}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-3 text-xs text-muted">Kazanım ve soru bazlı analiz için sınavın cevap anahtarı/kazanım listesi gerekir; bu PDF biçimi yalnızca ders toplamlarını içerdiğinden bu sınav için soru düzeyinde veri yoktur.</p>
    </Card>
  );
}

function Checks({ data }: { data: Resp }) {
  const e = data.exam;
  const avg = data.averages_check ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Hesaplama kuralları</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>Yanlış/doğru oranı: <b>{e.wrong_divisor} yanlış 1 doğruyu götürür</b></p>
          <p>Negatif ders netinin 0'a yuvarlanması: <b>{e.clamp_negative_subject_net ? "PDF'te gözlendi" : "Gözlenmedi"}</b>{e.clamp_negative_subject_net && <span className="text-muted"> — PDF değerleri korunur, hesaplanan değerler ayrıca saklanır.</span>}</p>
          <p>Analizlerde PDF'teki toplam net kullanılır; PDF'te yoksa doğru/yanlıştan hesaplanan değer kullanılır.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>PDF ortalamaları ile karşılaştırma</CardTitle><CardDescription>Yükleme anında okunan satırlardan hesaplanan ortalamalar</CardDescription></div></CardHeader>
        {!avg.length ? <p className="px-5 pb-5 text-sm text-muted">Bu sınav için PDF ortalama satırı yok.</p> : (
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-4 py-2 text-left font-medium">Gösterge</th><th className="px-4 py-2 text-right font-medium">PDF</th><th className="px-4 py-2 text-right font-medium">Okunan</th><th className="px-4 py-2" /></tr></thead>
            <tbody>
              {avg.map((a) => (
                <tr key={a.label} className="border-t border-border">
                  <td className="px-4 py-1.5">{a.label}</td>
                  <td className="num px-4 py-1.5 text-right">{fmt(Number(a.pdf))}</td>
                  <td className="num px-4 py-1.5 text-right">{fmt(Number(a.calculated))}</td>
                  <td className="px-4 py-1.5">{a.ok ? <Badge tone="success">Uyumlu</Badge> : <Badge tone="warning">Farklı</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function ExamAi({ examId, centerId, yearId, classes }: { examId: string; centerId: number; yearId: number; classes: { id: number; name: string; center_id: number; academic_year_id: number }[] }) {
  const list = useApi<Analysis[]>(`/ai/exams/${examId}`);
  const usage = useApi<AiUsage>("/ai/usage");
  const [cls, setCls] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const run = async (force: boolean) => {
    setBusy(true);
    try {
      const a = await api<Analysis>("/ai/exams", { method: "POST", body: { exam_id: examId, class_id: cls ? Number(cls) : null, force } });
      list.setData((p) => [a, ...(p || []).filter((x) => x.id !== a.id)]);
      usage.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Analiz oluşturulamadı.");
    } finally {
      setBusy(false);
    }
  };
  const opts = classes.filter((c) => c.center_id === centerId && c.academic_year_id === yearId);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-auto" value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Kapsam">
          <option value="">Tüm sınav (kurum analizi)</option>
          {opts.map((c) => <option key={c.id} value={c.id}>{c.name} sınıfı</option>)}
        </Select>
        <Button loading={busy} onClick={() => run(false)}><Sparkles className="size-4" /> Analiz oluştur</Button>
        <Button variant="secondary" loading={busy} onClick={() => run(true)}>Yeniden oluştur</Button>
      </div>
      <UsageNotice usage={usage.data} />
      {list.data?.length ? list.data.map((a) => <AnalysisCard key={a.id} a={a} onSaved={(n) => list.setData((p) => (p || []).map((x) => (x.id === n.id ? n : x)))} />) : !list.loading && <EmptyState icon={Sparkles} title="Kayıtlı analiz yok" />}
    </div>
  );
}

function EditExam({ open, onOpenChange, exam, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; exam: Resp["exam"]; onSaved: () => void }) {
  const [f, setF] = React.useState({ name: exam.name, exam_date: exam.exam_date, description: exam.description || "" });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) setF({ name: exam.name, exam_date: exam.exam_date, description: exam.description || "" });
  }, [open, exam]);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/exams/${exam.id}`, { method: "PUT", body: { ...f, description: f.description || null, grade_label: exam.grade_label } });
      toast.success("Sınav bilgileri güncellendi.");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Sınav bilgilerini düzenle" footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Vazgeç</Button><Button loading={busy} onClick={save}>Kaydet</Button></>}>
      <div className="space-y-3">
        <Field label="Sınav adı"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Tarih"><Input type="date" value={f.exam_date} onChange={(e) => setF({ ...f, exam_date: e.target.value })} /></Field>
        <Field label="Açıklama"><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Notice>Sonuç değerleri buradan değiştirilemez; hatalı aktarım için aktarımı geri alıp düzeltilmiş dosyayla yeniden yükleyin.</Notice>
      </div>
    </Dialog>
  );
}
