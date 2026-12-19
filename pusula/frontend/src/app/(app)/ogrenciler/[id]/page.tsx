"use client";

import { FileDown, MessageCircle, MoreHorizontal, Pencil, Sparkles, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { AlertDot, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ErrorState, Notice } from "@/components/ui/empty";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { PageSkeleton } from "@/components/ui/skeleton";
import { Delta, KpiCard } from "@/components/ui/stat";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ApiError } from "@/lib/api";
import { fmt, fmtPct } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { AiTab } from "./ai-tab";
import { AlertsTab } from "./alerts-tab";
import { EditStudentDialog, ReportDialog, WhatsAppDialog } from "./dialogs";
import { GoalsTab } from "./goals-tab";
import { HistoryTab } from "./history-tab";
import { MeetingsTab } from "./meetings-tab";
import { NotesTab } from "./notes-tab";
import { OverviewTab } from "./overview-tab";
import { RecordTab } from "./record-tab";
import { SubjectsTab } from "./subjects-tab";
import type { StudentResp } from "./types";

export default function StudentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { meta, filters, can } = useSession();
  const [examTypeId, setExamTypeId] = React.useState<number | null>(null);
  const { data, error, loading, reload } = useApi<StudentResp>(`/students/${id}`, { exam_type_id: examTypeId });
  const [tab, setTab] = React.useState("genel");
  const [edit, setEdit] = React.useState(false);
  const [report, setReport] = React.useState(false);
  const [wa, setWa] = React.useState(false);
  const [del, setDel] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (t) setTab(t);
  }, []);
  // İlk açılışta üst çubuktaki sınav türü öğrencinin girdiği türlerden biriyse onu kullan
  React.useEffect(() => {
    if (data && examTypeId === null && filters.examTypeId && data.exam_types_taken.includes(filters.examTypeId) && data.exam_type.id !== filters.examTypeId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setExamTypeId(filters.examTypeId);
    }
  }, [data, examTypeId, filters.examTypeId]);

  if (error) return <ErrorState message={error.status === 404 ? "Öğrenci bulunamadı veya bu öğrenciyi görüntüleme yetkiniz yok." : error.message} onRetry={reload} />;
  if (!data) return <PageSkeleton />;
  const { student: s, metrics: m, series } = data;
  const types = meta.exam_types.filter((t) => data.exam_types_taken.includes(t.id));
  const openAlerts = data.alerts.filter((a) => !a.reviewed && (a.level === "red" || a.level === "orange"));

  async function softDelete() {
    setBusy(true);
    try {
      await api(`/students/${id}`, { method: "DELETE" });
      toast.success("Öğrenci silindi. Silinenler listesinden geri alınabilir.");
      router.push("/ogrenciler");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Silinemedi.");
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    try {
      await api(`/students/${id}/restore`, { method: "POST" });
      toast.success("Öğrenci geri alındı.");
      reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Geri alınamadı.");
    }
  }

  return (
    <div className={loading ? "opacity-70 transition-opacity" : ""}>
      <div className="mb-1 text-xs text-muted">
        <Link href="/ogrenciler" className="hover:text-text">Öğrenciler</Link> / {s.full_name}
      </div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-base font-semibold text-primary">
            {s.full_name.split(" ").map((p) => p[0]).slice(0, 2).join("").toLocaleUpperCase("tr-TR")}
          </div>
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
              {s.full_name}
              {!s.is_active && <Badge>Pasif</Badge>}
              {s.deleted_at && <Badge tone="danger">Silinmiş</Badge>}
              {openAlerts.length > 0 && (
                <button onClick={() => setTab("uyarilar")} className="cursor-pointer">
                  <Badge tone={openAlerts.some((a) => a.level === "red") ? "danger" : "warning"}>
                    <AlertDot level={openAlerts.some((a) => a.level === "red") ? "red" : "orange"} /> {openAlerts.length} incelenmemiş önemli uyarı
                  </Badge>
                </button>
              )}
            </h1>
            <p className="mt-1 text-sm text-muted">
              {[s.student_no && `No: ${s.student_no}${s.student_no_verified ? " (doğrulanmış)" : ""}`, s.center, s.group, s.class, s.field].filter(Boolean).join(" · ") || "Kayıt bilgisi yok"}
            </p>
            <p className="mt-0.5 text-xs text-muted">Danışman: {s.advisor || "atanmamış"}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {types.length > 1 && (
            <select
              className="h-8 rounded-md border border-border bg-surface px-2 text-xs"
              value={data.exam_type.id}
              onChange={(e) => setExamTypeId(Number(e.target.value))}
              aria-label="Sınav türü"
            >
              {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          {can("ai.use") && (
            <Button size="sm" variant="secondary" onClick={() => setTab("ai")}>
              <Sparkles /> Yapay zekâ analizi
            </Button>
          )}
          {can("reports.create") && (
            <Button size="sm" variant="secondary" onClick={() => setReport(true)}>
              <FileDown /> PDF rapor
            </Button>
          )}
          {can("guidance.edit") && (
            <Button size="sm" variant="secondary" onClick={() => setWa(true)}>
              <MessageCircle /> Veli mesajı
            </Button>
          )}
          {can("students.edit") && (
            <Button size="sm" onClick={() => setEdit(true)}>
              <Pencil /> Düzenle
            </Button>
          )}
          {(can("students.delete") || can("students.merge")) && (
            <Menu>
              <MenuTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label="Diğer işlemler">
                  <MoreHorizontal />
                </Button>
              </MenuTrigger>
              <MenuContent>
                {can("students.merge") && <MenuItem onSelect={() => setTab("kayit")}>Birleştir / ayır</MenuItem>}
                {can("students.delete") && <MenuSeparator />}
                {can("students.delete") &&
                  (s.deleted_at ? (
                    <MenuItem onSelect={restore}><Undo2 /> Geri al</MenuItem>
                  ) : (
                    <MenuItem onSelect={() => setDel(true)} className="text-danger"><Trash2 /> Öğrenciyi sil</MenuItem>
                  ))}
              </MenuContent>
            </Menu>
          )}
        </div>
      </div>

      {series.length === 0 ? (
        <Notice className="mb-4">Bu öğrencinin {data.exam_type.name} türünde kayıtlı sınav sonucu yok. Sonuçlar sınav PDF'i yüklendiğinde görünür.</Notice>
      ) : m.insufficient_data ? (
        <Notice className="mb-4">Yalnızca bir sınav sonucu var; gelişim ve değişim yorumu için en az iki sınav gerekir.</Notice>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <KpiCard label="Son net" value={fmt(m.last_net)} sub={<Delta value={m.change_last} />} />
        <KpiCard label="Son puan" value={fmt(m.last_score)} />
        <KpiCard label="Ortalama net" value={fmt(m.mean_net)} sub={m.max_net !== null ? `En yüksek ${fmt(m.max_net)}` : undefined} />
        <KpiCard
          label="Kurum içi sıra"
          value={m.last_rank ? `${m.last_rank} / ${m.last_exam_n}` : "—"}
          sub={m.last_percentile !== null ? `Yüzdelik ${fmt(m.last_percentile, 1)}` : undefined}
          hint="Bu sınava giren kurum öğrencileri arasındaki konum. Türkiye geneli sıralama değildir."
        />
        <KpiCard
          label="Göreli konum (z)"
          value={fmt(m.last_z, 2)}
          sub={<Delta value={m.z_change_last} digits={2} />}
          hint="Sınav ortalamasından kaç standart sapma uzakta. Sınav zorluğu değişse de karşılaştırılabilir. Az katılımlı sınavlarda hesaplanmaz."
        />
        <KpiCard
          label="Ortak katılımcıya göre"
          value={<Delta value={m.common_change?.relative_change ?? null} className="text-2xl" />}
          sub={m.common_change ? `${m.common_change.n_common} ortak öğrenci` : "Yetersiz veri"}
          hint="Öğrencinin net değişimi eksi aynı iki sınava giren öğrencilerin ortalama değişimi. Pozitif değer, sınav zorlaşsa bile göreli ilerleme demektir."
        />
        <KpiCard
          label="Hedefe kalan"
          value={m.goal_gap_net !== null ? (m.goal_gap_net <= 0 ? <span className="text-success">Ulaşıldı</span> : `${fmt(m.goal_gap_net)} net`) : "—"}
          sub={m.goal.target_net !== null ? `Hedef ${fmt(m.goal.target_net)} net` : can("guidance.edit") ? <button className="text-primary hover:underline" onClick={() => setTab("hedefler")}>Hedef belirle</button> : "Hedef yok"}
        />
        <KpiCard
          label="İstikrar"
          value={m.stability ? m.stability.charAt(0).toLocaleUpperCase("tr-TR") + m.stability.slice(1) : "—"}
          sub={m.volatility_last5 !== null ? `Son 5 sınav std. ${fmt(m.volatility_last5)}` : "En az 3 sınav gerekir"}
          hint={`Boş oranı ${fmtPct(m.blank_ratio !== null ? m.blank_ratio * 100 : null)}, doğruluk ${fmtPct(m.accuracy !== null ? m.accuracy * 100 : null)} (son sınav).`}
        />
      </div>

      <Tabs value={tab} onValueChange={setTab} className="mt-6">
        <TabsList>
          <TabsTrigger value="genel">Genel gelişim</TabsTrigger>
          <TabsTrigger value="dersler">Dersler</TabsTrigger>
          <TabsTrigger value="sinavlar">Sınav geçmişi</TabsTrigger>
          <TabsTrigger value="uyarilar">Uyarılar{data.alerts.length ? ` (${data.alerts.length})` : ""}</TabsTrigger>
          <TabsTrigger value="hedefler">Hedefler</TabsTrigger>
          <TabsTrigger value="rehberlik">Rehberlik notları</TabsTrigger>
          <TabsTrigger value="gorusmeler">Veli görüşmeleri</TabsTrigger>
          <TabsTrigger value="ai">Yapay zekâ analizi</TabsTrigger>
          <TabsTrigger value="kayit">Kayıt bilgileri</TabsTrigger>
        </TabsList>
        <div className="pt-5">
          <TabsContent value="genel"><OverviewTab data={data} /></TabsContent>
          <TabsContent value="dersler"><SubjectsTab data={data} /></TabsContent>
          <TabsContent value="sinavlar"><HistoryTab data={data} /></TabsContent>
          <TabsContent value="uyarilar"><AlertsTab data={data} onChanged={reload} /></TabsContent>
          <TabsContent value="hedefler"><GoalsTab data={data} onChanged={reload} /></TabsContent>
          <TabsContent value="rehberlik"><NotesTab studentId={id} /></TabsContent>
          <TabsContent value="gorusmeler"><MeetingsTab studentId={id} /></TabsContent>
          <TabsContent value="ai"><AiTab data={data} /></TabsContent>
          <TabsContent value="kayit"><RecordTab data={data} onChanged={reload} /></TabsContent>
        </div>
      </Tabs>

      <EditStudentDialog open={edit} onOpenChange={setEdit} student={s} onSaved={reload} />
      <ReportDialog open={report} onOpenChange={setReport} studentId={id} examTypeId={data.exam_type.id} />
      <WhatsAppDialog open={wa} onOpenChange={setWa} studentId={id} examTypeId={data.exam_type.id} />
      <ConfirmDialog
        open={del}
        onOpenChange={setDel}
        title="Öğrenciyi sil"
        description="Öğrenci listelerden kaldırılır ancak sonuçları silinmez. Yönetici “Silinenler” listesinden geri alabilir."
        confirmText="Sil"
        danger
        loading={busy}
        onConfirm={softDelete}
      />
    </div>
  );
}
