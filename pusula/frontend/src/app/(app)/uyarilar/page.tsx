"use client";

import { CheckCircle2, Play } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/app-shell";
import { ALERT_LABEL, ALERT_TONE, AlertDot, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, Notice } from "@/components/ui/empty";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented } from "@/components/ui/tabs";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import type { AlertItem } from "../ogrenciler/[id]/types";

type Row = AlertItem & { student: { id: string; full_name: string; center: string | null; class: string | null; advisor: string | null } };
type Resp = { counts: Record<string, number>; alerts: Row[] };
type Teacher = { id: string; full_name: string; role_name: string };

const LEVELS = ["red", "orange", "yellow", "green"] as const;

export default function AlertsPage() {
  const { can, filters } = useSession();
  const [level, setLevel] = React.useState<string>("");
  const [rev, setRev] = React.useState<"open" | "reviewed" | "all">("open");
  const [mine, setMine] = React.useState(false);
  const q = useApi<Resp>(can("alerts.manage") ? "/alerts" : null, {
    level: level || undefined, exam_type_id: filters.examTypeId, reviewed: rev === "all" ? undefined : rev === "reviewed", responsible: mine ? "me" : undefined,
  });
  const teachers = useApi<Teacher[]>(can("alerts.manage") ? "/users/teachers" : null);
  const [sel, setSel] = React.useState<Row | null>(null);
  const [form, setForm] = React.useState({ note: "", follow: "", resp: "" });
  const [busy, setBusy] = React.useState(false);
  const [running, setRunning] = React.useState(false);

  if (!can("alerts.manage")) return <EmptyState title="Erken uyarıları görme yetkiniz yok" />;

  const save = async (reviewed: boolean) => {
    if (!sel) return;
    setBusy(true);
    try {
      await api(`/alerts/${sel.id}`, { method: "PUT", body: { reviewed, review_note: form.note || null, follow_up_date: form.follow || null, responsible_id: form.resp || null } });
      toast.success(reviewed ? "İncelendi olarak işaretlendi." : "Güncellendi.");
      setSel(null);
      q.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const runAll = async () => {
    setRunning(true);
    try {
      const r = await api<Record<string, number>>("/alerts/run", { method: "POST" });
      toast.success(`Kurallar çalıştırıldı (${Object.entries(r).map(([k, v]) => `${k}: ${v}`).join(", ")}).`);
      q.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Çalıştırılamadı.");
    } finally {
      setRunning(false);
    }
  };
  const counts = q.data?.counts;
  return (
    <div>
      <PageHeader
        title="Erken uyarılar"
        description="Akademik verilere dayalı kural tabanlı uyarılar. Psikolojik değerlendirme veya tanı değildir."
        actions={can("settings.manage") && <Button variant="secondary" loading={running} onClick={runAll}><Play className="size-4" /> Kuralları şimdi çalıştır</Button>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {LEVELS.map((l) => (
          <button key={l} onClick={() => setLevel(level === l ? "" : l)} className={cn("rounded-lg border bg-surface p-4 text-left transition-colors cursor-pointer", level === l ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/40")}>
            <div className="flex items-center gap-2 text-sm text-muted"><AlertDot level={l} /> {ALERT_LABEL[l]}</div>
            <div className="num mt-1 text-2xl font-semibold">{counts ? counts[l] ?? 0 : "—"}</div>
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented value={rev} onChange={setRev} options={[{ value: "open", label: "İncelenmemiş" }, { value: "reviewed", label: "İncelenmiş" }, { value: "all", label: "Tümü" }]} />
        <Segmented value={mine ? "me" : "all"} onChange={(v) => setMine(v === "me")} options={[{ value: "all", label: "Herkes" }, { value: "me", label: "Sorumlusu benim" }]} />
        {level && <Button size="sm" variant="ghost" onClick={() => setLevel("")}>Seviye filtresini kaldır</Button>}
      </div>
      {q.loading ? <Skeleton className="h-96" /> : q.error ? <ErrorState message={q.error.message} onRetry={q.reload} /> : !q.data?.alerts.length ? (
        <Card><EmptyState icon={CheckCircle2} title="Bu filtrede uyarı yok" /></Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>{["Seviye", "Öğrenci", "Uyarı", "Önerilen eylem", "Takip", "Oluşturma", ""].map((h) => <th key={h} className="px-4 py-2 text-left font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {q.data.alerts.map((a) => (
                  <tr key={a.id} className="border-t border-border align-top">
                    <td className="px-4 py-3"><Badge tone={ALERT_TONE[a.level]}>{a.level_label}</Badge></td>
                    <td className="px-4 py-3">
                      <Link href={`/ogrenciler/${a.student.id}?tab=uyarilar`} className="font-medium hover:text-primary">{a.student.full_name}</Link>
                      <div className="text-xs text-muted">{[a.student.center, a.student.class].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="max-w-md px-4 py-3"><div className="font-medium">{a.title}</div><div className="text-xs text-muted">{a.reason}</div>{a.review_note && <div className="mt-1 text-xs">Not: {a.review_note}</div>}</td>
                    <td className="max-w-xs px-4 py-3 text-xs text-muted">{a.suggested_action ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs">{a.follow_up_date ? fmtDate(a.follow_up_date) : "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{fmtDate(a.created_at)}{a.reviewed && <div className="text-success">İncelendi</div>}</td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => { setSel(a); setForm({ note: a.review_note || "", follow: a.follow_up_date || "", resp: "" }); }}>{a.reviewed ? "Düzenle" : "İncele"}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Dialog open={!!sel} onOpenChange={(v) => !v && setSel(null)} title="Uyarıyı incele" description={sel ? `${sel.student.full_name} · ${sel.title}` : undefined}
        footer={<>{sel?.reviewed && <Button variant="ghost" loading={busy} onClick={() => save(false)}>İncelenmedi yap</Button>}<Button variant="secondary" onClick={() => setSel(null)}>Vazgeç</Button><Button loading={busy} onClick={() => save(true)}>İncelendi olarak kaydet</Button></>}>
        <div className="space-y-3">
          {sel && <Notice>{sel.reason}</Notice>}
          <Field label="İnceleme notu"><Textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Takip tarihi"><Input type="date" value={form.follow} onChange={(e) => setForm({ ...form, follow: e.target.value })} /></Field>
            <Field label="Sorumlu öğretmen">
              <Select value={form.resp} onChange={(e) => setForm({ ...form, resp: e.target.value })}>
                <option value="">Değiştirme</option>
                {teachers.data?.map((t) => <option key={t.id} value={t.id}>{t.full_name}</option>)}
              </Select>
            </Field>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
