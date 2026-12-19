"use client";

import { CalendarPlus } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Segmented, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ApiError } from "@/lib/api";
import { fmt, fmtDate, foldTr } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { AUDIENCE, CHANNEL, type Meeting } from "../ogrenciler/[id]/meetings-tab";

type Period = { id: number; name: string; start_date: string; end_date: string; academic_year_id: number | null; center_id: number | null; group_id: number | null; description: string | null };
type Progress = {
  period: Period; total_students: number; done: number; missing: number;
  teachers: { teacher_id: string | null; teacher: string; total: number; reached: number; unreachable: number; unique_students: number }[];
  students: { id: string; full_name: string; center: string | null; class: string | null; advisor: string | null; meeting_count: number; last_status: string | null; last_status_label: string; done: boolean }[];
};
type Brief = { id: string; full_name: string; center: string | null; class: string | null };
type MeetingsResp = { meetings: (Meeting & { student: Brief })[]; follow_ups: (Meeting & { student: Brief })[]; statuses: Record<string, string> };

export default function GuidancePage() {
  const { can } = useSession();
  if (!can("guidance.edit")) return <EmptyState title="Rehberlik sayfasını görme yetkiniz yok" />;
  return (
    <div>
      <PageHeader title="Rehberlik ve veli görüşmeleri" description="Arama dönemleri, görüşme ilerlemesi, takip listesi ve öğretmen istatistikleri. Mesajlar otomatik gönderilmez." />
      <Tabs defaultValue="donem">
        <TabsList>
          <TabsTrigger value="donem">Arama dönemleri</TabsTrigger>
          <TabsTrigger value="gorusmeler">Tüm görüşmeler</TabsTrigger>
        </TabsList>
        <div className="mt-4">
          <TabsContent value="donem"><Periods /></TabsContent>
          <TabsContent value="gorusmeler"><Meetings /></TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

function Periods() {
  const { can, meta, filters } = useSession();
  const periods = useApi<Period[]>("/guidance/periods");
  const [pid, setPid] = React.useState<number | null>(null);
  const [form, setForm] = React.useState<Record<string, string> | null>(null);
  const [editId, setEditId] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [show, setShow] = React.useState<"missing" | "done" | "all">("missing");
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (periods.data?.length && pid === null) setPid(periods.data[0].id);
  }, [periods.data, pid]);
  const prog = useApi<Progress>(pid ? `/guidance/periods/${pid}/progress` : null);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const body = { name: form.name, start_date: form.start_date, end_date: form.end_date, academic_year_id: form.academic_year_id ? Number(form.academic_year_id) : null, center_id: form.center_id ? Number(form.center_id) : null, group_id: form.group_id ? Number(form.group_id) : null, description: form.description || null };
      const p = await api<Period>(editId ? `/guidance/periods/${editId}` : "/guidance/periods", { method: editId ? "PUT" : "POST", body });
      toast.success("Dönem kaydedildi.");
      setForm(null);
      await periods.reload();
      setPid(p.id);
      prog.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const openNew = () => {
    setEditId(null);
    const t = new Date();
    const end = new Date(t.getTime() + 14 * 864e5);
    setForm({ name: "", start_date: t.toISOString().slice(0, 10), end_date: end.toISOString().slice(0, 10), academic_year_id: String(filters.yearId ?? ""), center_id: String(filters.centerId ?? ""), group_id: "", description: "" });
  };
  if (periods.loading) return <Skeleton className="h-80" />;
  if (periods.error) return <ErrorState message={periods.error.message} onRetry={periods.reload} />;
  const p = prog.data;
  const students = (p?.students ?? []).filter((s) => (show === "all" || (show === "done" ? s.done : !s.done)) && (!q || foldTr(s.full_name).includes(foldTr(q))));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {periods.data?.length ? (
          <Select className="w-auto" value={pid ?? ""} onChange={(e) => setPid(Number(e.target.value))} aria-label="Dönem">
            {periods.data.map((x) => <option key={x.id} value={x.id}>{x.name} ({fmtDate(x.start_date)} – {fmtDate(x.end_date)})</option>)}
          </Select>
        ) : null}
        {can("meetings.manage") && <Button onClick={openNew}><CalendarPlus className="size-4" /> Yeni arama dönemi</Button>}
        {can("meetings.manage") && p && <Button variant="ghost" onClick={() => { setEditId(p.period.id); setForm({ name: p.period.name, start_date: p.period.start_date, end_date: p.period.end_date, academic_year_id: String(p.period.academic_year_id ?? ""), center_id: String(p.period.center_id ?? ""), group_id: String(p.period.group_id ?? ""), description: p.period.description ?? "" }); }}>Dönemi düzenle</Button>}
      </div>
      {!periods.data?.length ? (
        <Card><EmptyState title="Henüz arama dönemi yok" description="Örneğin '1. Dönem Veli Aramaları' gibi bir dönem açın; dönem içinde hangi öğrencilerin velisiyle görüşüldüğü burada izlenir." /></Card>
      ) : prog.loading ? <Skeleton className="h-80" /> : prog.error ? <ErrorState message={prog.error.message} /> : p && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4"><div className="text-xs text-muted">Kapsamdaki öğrenci</div><div className="num mt-1 text-2xl font-semibold">{p.total_students}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted">Görüşülen</div><div className="num mt-1 text-2xl font-semibold">{p.done}</div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-success" style={{ width: `${p.total_students ? (100 * p.done) / p.total_students : 0}%` }} /></div>
              <div className="mt-1 text-xs text-muted">%{fmt(p.total_students ? (100 * p.done) / p.total_students : 0, 0)} tamamlandı</div></Card>
            <Card className="p-4"><div className="text-xs text-muted">Görüşülmeyen</div><div className="num mt-1 text-2xl font-semibold text-warning">{p.missing}</div></Card>
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader className="flex-wrap">
                <CardTitle>Öğrenciler</CardTitle>
                <div className="flex gap-2">
                  <Input className="w-48" placeholder="Ara…" value={q} onChange={(e) => setQ(e.target.value)} />
                  <Segmented value={show} onChange={setShow} options={[{ value: "missing", label: "Görüşülmeyen" }, { value: "done", label: "Görüşülen" }, { value: "all", label: "Tümü" }]} />
                </div>
              </CardHeader>
              <div className="max-h-[60vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-surface-2 text-xs text-muted"><tr>{["Öğrenci", "Sınıf", "Danışman", "Görüşme", "Son durum"].map((h) => <th key={h} className="px-4 py-2 text-left font-medium">{h}</th>)}</tr></thead>
                  <tbody>
                    {students.map((s) => (
                      <tr key={s.id} className="border-t border-border">
                        <td className="px-4 py-2"><Link className="font-medium hover:text-primary" href={`/ogrenciler/${s.id}?tab=gorusmeler`}>{s.full_name}</Link></td>
                        <td className="px-4 py-2 text-muted">{s.class ?? "—"}</td>
                        <td className="px-4 py-2 text-muted">{s.advisor ?? "—"}</td>
                        <td className="num px-4 py-2">{s.meeting_count}</td>
                        <td className="px-4 py-2"><Badge tone={s.done ? "success" : s.last_status === "ulasilamadi" ? "danger" : s.last_status ? "warning" : "neutral"}>{s.last_status_label}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!students.length && <p className="py-8 text-center text-sm text-muted">Bu filtrede öğrenci yok.</p>}
              </div>
            </Card>
            <Card>
              <CardHeader><div><CardTitle>Öğretmen istatistikleri</CardTitle><CardDescription>Bu dönemde kaydedilen görüşmeler</CardDescription></div></CardHeader>
              {!p.teachers.length ? <p className="px-5 pb-5 text-sm text-muted">Bu dönemde görüşme kaydı yok.</p> : (
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-4 py-2 text-left font-medium">Öğretmen</th><th className="px-2 py-2 text-right font-medium">Kayıt</th><th className="px-2 py-2 text-right font-medium">Ulaşılan</th><th className="px-4 py-2 text-right font-medium">Ulaşılamayan</th></tr></thead>
                  <tbody>{p.teachers.map((t) => <tr key={t.teacher_id ?? "-"} className="border-t border-border"><td className="px-4 py-2">{t.teacher}</td><td className="num px-2 py-2 text-right">{t.total}</td><td className="num px-2 py-2 text-right">{t.reached}</td><td className="num px-4 py-2 text-right">{t.unreachable}</td></tr>)}</tbody>
                </table>
              )}
            </Card>
          </div>
        </>
      )}
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)} title={editId ? "Dönemi düzenle" : "Yeni arama dönemi"} footer={<><Button variant="secondary" onClick={() => setForm(null)}>Vazgeç</Button><Button loading={busy} disabled={!form?.name.trim()} onClick={save}>Kaydet</Button></>}>
        {form && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dönem adı" className="sm:col-span-2"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Örn. Ekim veli aramaları" /></Field>
            <Field label="Başlangıç"><Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></Field>
            <Field label="Bitiş"><Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></Field>
            <Field label="Eğitim yılı"><Select value={form.academic_year_id} onChange={(e) => setForm({ ...form, academic_year_id: e.target.value })}><option value="">Tümü</option>{meta?.academic_years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</Select></Field>
            <Field label="Merkez"><Select value={form.center_id} onChange={(e) => setForm({ ...form, center_id: e.target.value })}><option value="">Tümü</option>{meta?.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Grup"><Select value={form.group_id} onChange={(e) => setForm({ ...form, group_id: e.target.value })}><option value="">Tümü</option>{meta?.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select></Field>
            <Field label="Açıklama" className="sm:col-span-2"><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Meetings() {
  const [status, setStatus] = React.useState("");
  const [mine, setMine] = React.useState(false);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const q = useApi<MeetingsResp>("/guidance/meetings", { status: status || undefined, mine: mine || undefined, date_from: from || undefined, date_to: to || undefined });
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader className="flex-wrap">
          <CardTitle>Görüşmeler</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Select className="w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Durum">
              <option value="">Tüm durumlar</option>
              {Object.entries(q.data?.statuses ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Input type="date" className="w-auto" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Başlangıç" />
            <Input type="date" className="w-auto" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Bitiş" />
            <Segmented value={mine ? "me" : "all"} onChange={(v) => setMine(v === "me")} options={[{ value: "all", label: "Herkes" }, { value: "me", label: "Benimkiler" }]} />
          </div>
        </CardHeader>
        {q.loading ? <Skeleton className="m-5 h-40" /> : q.error ? <ErrorState message={q.error.message} /> : !q.data?.meetings.length ? <EmptyState title="Görüşme kaydı yok" description="Görüşmeler öğrenci profilindeki 'Veli görüşmeleri' sekmesinden eklenir." /> : (
          <ul className="divide-y divide-border">
            {q.data.meetings.map((m) => (
              <li key={m.id} className="px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="num font-medium">{fmtDate(m.meeting_date)}</span>
                  <Link href={`/ogrenciler/${m.student.id}?tab=gorusmeler`} className="font-medium hover:text-primary">{m.student.full_name}</Link>
                  <Badge tone="neutral">{m.status_label}</Badge>
                  <span className="text-xs text-muted">{AUDIENCE[m.audience] ?? m.audience} · {CHANNEL[m.channel] ?? m.channel} · {m.teacher ?? "—"}</span>
                </div>
                {m.note && <p className="mt-1 line-clamp-2 text-muted">{m.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <CardHeader><div><CardTitle>Yaklaşan takipler</CardTitle><CardDescription>Tekrar aranacak, takip gereken ve planlanan görüşmeler</CardDescription></div></CardHeader>
        {!q.data?.follow_ups.length ? <p className="px-5 pb-5 text-sm text-muted">Yaklaşan takip yok.</p> : (
          <ul className="divide-y divide-border">
            {q.data.follow_ups.map((m) => (
              <li key={m.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
                <Link href={`/ogrenciler/${m.student.id}?tab=gorusmeler`} className="hover:text-primary">{m.student.full_name}<div className="text-xs text-muted">{m.status_label}</div></Link>
                <span className="num text-xs">{fmtDate(m.follow_up_date)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
