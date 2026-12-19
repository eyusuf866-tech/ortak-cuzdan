"use client";

import { PhoneCall } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState, Notice } from "@/components/ui/empty";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Delta } from "@/components/ui/stat";
import { api, ApiError } from "@/lib/api";
import { fmt, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

export type Meeting = {
  id: number; student_id: string; period_id: number | null; teacher_id: string | null; teacher: string | null; meeting_date: string;
  audience: string; channel: string; status: string; status_label: string; note: string | null; goals: string | null; decisions: string | null; follow_up_date: string | null;
};
type Resp = { meetings: Meeting[]; since_last: { meeting_id: number; meeting_date: string; changes: { exam_type_id: number; then: number; now: number; change: number; new_exams: number }[] } | null; statuses?: Record<string, string> };
type Period = { id: number; name: string; start_date: string; end_date: string };

const TONE: Record<string, "success" | "warning" | "danger" | "neutral" | "primary"> = {
  planlandi: "primary", gorusuldu: "success", tamamlandi: "success", ulasilamadi: "danger", tekrar_aranacak: "warning", takip_gerekiyor: "warning",
};
export const AUDIENCE: Record<string, string> = { veli: "Veli", ogrenci: "Öğrenci", veli_ogrenci: "Veli ve öğrenci" };
export const CHANNEL: Record<string, string> = { telefon: "Telefon", yuz_yuze: "Yüz yüze", cevrimici: "Çevrim içi", mesaj: "Mesaj" };

const today = () => new Date().toISOString().slice(0, 10);

export function MeetingsTab({ studentId }: { studentId: string }) {
  const { can, me, meta } = useSession();
  const q = useApi<Resp>(`/students/${studentId}/meetings`);
  const periods = useApi<Period[]>(can("guidance.edit") ? "/guidance/periods" : null);
  const [form, setForm] = React.useState<Record<string, string> | null>(null);
  const [editId, setEditId] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const statuses = q.data?.statuses ?? {};
  const etName = (id: number) => meta?.exam_types.find((e) => e.id === id)?.code ?? "";

  const openNew = () => {
    setEditId(null);
    const t = today();
    const active = periods.data?.find((p) => p.start_date <= t && t <= p.end_date);
    setForm({ meeting_date: today(), audience: "veli", channel: "telefon", status: "gorusuldu", note: "", goals: "", decisions: "", follow_up_date: "", period_id: active ? String(active.id) : "" });
  };
  const openEdit = (m: Meeting) => {
    setEditId(m.id);
    setForm({ meeting_date: m.meeting_date, audience: m.audience, channel: m.channel, status: m.status, note: m.note || "", goals: m.goals || "", decisions: m.decisions || "", follow_up_date: m.follow_up_date || "", period_id: m.period_id ? String(m.period_id) : "" });
  };
  const save = async () => {
    if (!form) return;
    setBusy(true);
    const body = { ...form, note: form.note || null, goals: form.goals || null, decisions: form.decisions || null, follow_up_date: form.follow_up_date || null, period_id: form.period_id ? Number(form.period_id) : null };
    try {
      await api(editId ? `/students/${studentId}/meetings/${editId}` : `/students/${studentId}/meetings`, { method: editId ? "PUT" : "POST", body });
      toast.success("Görüşme kaydedildi.");
      setForm(null);
      q.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };

  if (me?.role === "branch") return <EmptyState title="Görüşme kayıtları bu rol için görünmez" />;
  if (q.loading) return <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-24" /></div>;
  if (q.error) return <ErrorState message={q.error.message} onRetry={q.reload} />;
  const d = q.data!;
  return (
    <div className="space-y-4">
      {d.since_last && (
        <Card className="p-4">
          <div className="text-sm font-medium">Son görüşmeden ({fmtDate(d.since_last.meeting_date)}) bu yana</div>
          {d.since_last.changes.length ? (
            <div className="mt-2 flex flex-wrap gap-6 text-sm">
              {d.since_last.changes.map((c) => (
                <div key={c.exam_type_id}>
                  <span className="text-muted">{etName(c.exam_type_id)}: </span>
                  <span className="num">{fmt(c.then)} → {fmt(c.now)} net</span> <Delta value={c.change} />
                  <span className="ml-2 text-xs text-muted">{c.new_exams} yeni sınav</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted">Görüşmeden sonra karşılaştırılabilir yeni sınav sonucu yok.</p>
          )}
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Görüşmeler</CardTitle>
          {can("guidance.edit") && <Button size="sm" onClick={openNew}><PhoneCall className="size-4" /> Görüşme ekle</Button>}
        </CardHeader>
        {!d.meetings.length ? (
          <EmptyState icon={PhoneCall} title="Kayıtlı görüşme yok" description="Görüşme kaydedildiğinde öğrencinin o anki akademik durumu da saklanır; sonraki görüşmede değişim gösterilir." />
        ) : (
          <ul className="divide-y divide-border">
            {d.meetings.map((m) => (
              <li key={m.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{fmtDate(m.meeting_date)}</span>
                    <Badge tone={TONE[m.status] ?? "neutral"}>{m.status_label}</Badge>
                    <span className="text-muted">{AUDIENCE[m.audience] ?? m.audience} · {CHANNEL[m.channel] ?? m.channel} · {m.teacher ?? "—"}</span>
                  </div>
                  {can("guidance.edit") && <Button size="sm" variant="ghost" onClick={() => openEdit(m)}>Düzenle</Button>}
                </div>
                {m.note && <p className="mt-1.5 whitespace-pre-wrap text-sm">{m.note}</p>}
                <div className="mt-1 grid gap-x-6 text-xs text-muted sm:grid-cols-3">
                  {m.goals && <span>Hedefler: {m.goals}</span>}
                  {m.decisions && <span>Kararlar: {m.decisions}</span>}
                  {m.follow_up_date && <span>Takip tarihi: {fmtDate(m.follow_up_date)}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Dialog
        open={!!form}
        onOpenChange={(v) => !v && setForm(null)}
        title={editId ? "Görüşmeyi düzenle" : "Yeni görüşme"}
        size="lg"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Vazgeç</Button><Button loading={busy} onClick={save}>Kaydet</Button></>}
      >
        {form && (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Tarih"><Input type="date" value={form.meeting_date} onChange={(e) => setForm({ ...form, meeting_date: e.target.value })} /></Field>
            <Field label="Durum">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {Object.entries(statuses).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Arama dönemi">
              <Select value={form.period_id} onChange={(e) => setForm({ ...form, period_id: e.target.value })}>
                <option value="">Dönem yok</option>
                {periods.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Kiminle">
              <Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                {Object.entries(AUDIENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Kanal">
              <Select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>
                {Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Takip tarihi"><Input type="date" value={form.follow_up_date} onChange={(e) => setForm({ ...form, follow_up_date: e.target.value })} /></Field>
            <Field label="Görüşme notu" className="sm:col-span-3"><Textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
            <Field label="Belirlenen hedefler" className="sm:col-span-3"><Textarea rows={2} value={form.goals} onChange={(e) => setForm({ ...form, goals: e.target.value })} /></Field>
            <Field label="Alınan kararlar" className="sm:col-span-3"><Textarea rows={2} value={form.decisions} onChange={(e) => setForm({ ...form, decisions: e.target.value })} /></Field>
            <div className="sm:col-span-3"><Notice>Veli telefonu ve mesaj metni için profildeki "Veli mesajı" düğmesini kullanın. Sistem otomatik mesaj göndermez.</Notice></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
