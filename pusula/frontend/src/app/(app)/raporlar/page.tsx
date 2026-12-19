"use client";

import { FileDown, FileText } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/empty";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useExamType, useSession } from "@/lib/session";
import { useApi, useDebounced } from "@/lib/use-api";
import type { ExamRow } from "../sinavlar/page";

type ReportRow = { id: number; kind: string; title: string; created_at: string | null; url: string };
type Brief = { id: string; full_name: string; center: string | null; class: string | null };
const ADMIN = new Set(["center_compare", "monthly"]);
const DESC: Record<string, string> = {
  student: "Seçilen öğrencinin tüm sınavları, ders gelişimi, hedef ve uyarıları.",
  parent: "Veliye verilebilecek sade dilli özet; rehberlik notları içermez.",
  class: "Bir sınavda tek sınıfın sonuçları ve ders ortalamaları.",
  branch: "Bir dersin sınavlar boyunca ve sınıflara göre başarısı.",
  exam: "Bir sınavın genel istatistikleri, dağılım ve sıralaması.",
  center_compare: "Merkezlerin aynı sınav türündeki ortalamaları.",
  guidance: "Görüşme dönemi veya tarih aralığındaki görüşme ve takipler.",
  monthly: "Ayın sınavları, aktarımları, uyarıları ve görüşmeleri.",
  term: "Bir eğitim yılındaki öğrenci gelişim özeti.",
};

export default function ReportsPage() {
  const { can, me, meta, filters } = useSession();
  const et = useExamType();
  const kinds = useApi<Record<string, string>>(can("reports.create") ? "/reports/kinds" : null);
  const list = useApi<ReportRow[]>(can("reports.create") ? "/reports" : null);
  const exams = useApi<ExamRow[]>("/exams", { exam_type_id: filters.examTypeId, center_id: filters.centerId, academic_year_id: filters.yearId });
  const periods = useApi<{ id: number; name: string }[]>(can("guidance.edit") ? "/guidance/periods" : null);
  const [kind, setKind] = React.useState("exam");
  const [p, setP] = React.useState<Record<string, string>>({});
  const [sq, setSq] = React.useState("");
  const dsq = useDebounced(sq, 250);
  const found = useApi<Brief[]>(kind === "student" || kind === "parent" ? (dsq.trim().length >= 2 ? "/students/search" : null) : null, { q: dsq });
  const [student, setStudent] = React.useState<Brief | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (!can("reports.create")) return <EmptyState title="Rapor oluşturma yetkiniz yok" />;

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setP({ ...p, [k]: e.target.value });
  const exam = exams.data?.find((x) => x.id === p.exam_id);
  const classes = meta?.classes.filter((c) => exam && c.center_id === exam.center_id) ?? [];
  const create = async () => {
    const body: Record<string, unknown> = { kind, exam_type_id: filters.examTypeId };
    if (kind === "student" || kind === "parent") { if (!student) return toast.error("Öğrenci seçin."); body.student_id = student.id; body.teacher_note = p.teacher_note || null; }
    if (kind === "exam" || kind === "class") { if (!p.exam_id) return toast.error("Sınav seçin."); body.exam_id = p.exam_id; }
    if (kind === "class") { if (!p.class_id) return toast.error("Sınıf seçin."); body.class_id = Number(p.class_id); }
    if (kind === "branch") { if (!p.subject_code) return toast.error("Ders seçin."); body.subject_code = p.subject_code; body.center_id = filters.centerId; body.academic_year_id = filters.yearId; }
    if (kind === "center_compare" || kind === "term") body.academic_year_id = Number(p.academic_year_id || filters.yearId);
    if (kind === "term") body.center_id = p.center_id ? Number(p.center_id) : filters.centerId;
    if (kind === "guidance") { body.period_id = p.period_id ? Number(p.period_id) : null; body.date_from = p.date_from || null; body.date_to = p.date_to || null; }
    if (kind === "monthly") { const [y, m] = (p.month || new Date().toISOString().slice(0, 7)).split("-"); body.year = Number(y); body.month = Number(m); }
    setBusy(true);
    try {
      const r = await api<{ url: string }>("/reports", { method: "POST", body });
      window.open(r.url, "_blank", "noopener");
      toast.success("Rapor oluşturuldu.");
      list.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Rapor oluşturulamadı.");
    } finally {
      setBusy(false);
    }
  };
  const avail = Object.entries(kinds.data ?? {}).filter(([k]) => !ADMIN.has(k) || me?.scope === "all").filter(([k]) => k !== "guidance" || can("guidance.edit"));
  const allowedSubj = me?.role === "branch" ? new Set(me.assignments.map((a) => a.subject_code)) : null;

  return (
    <div>
      <PageHeader title="Raporlar" description="A4 PDF raporlar kurum logosu, Türkçe karakterler ve sayfa numaralarıyla oluşturulur. Excel dışa aktarımı ilgili listelerden yapılır." />
      <div className="grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader><div><CardTitle>Yeni rapor</CardTitle><CardDescription>{DESC[kind]}</CardDescription></div></CardHeader>
          <CardContent className="space-y-4">
            <Field label="Rapor türü">
              <Select value={kind} onChange={(e) => { setKind(e.target.value); setP({}); }}>
                {avail.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            {(kind === "student" || kind === "parent") && (
              <>
                <Field label="Öğrenci">
                  {student ? (
                    <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">{student.full_name} <Button size="sm" variant="ghost" onClick={() => setStudent(null)}>Değiştir</Button></div>
                  ) : (
                    <>
                      <Input placeholder="Ad veya numara ile ara…" value={sq} onChange={(e) => setSq(e.target.value)} />
                      {found.data?.map((b) => (
                        <button key={b.id} className="mt-1 block w-full rounded-md px-3 py-1.5 text-left text-sm hover:bg-surface-2" onClick={() => { setStudent(b); setSq(""); }}>
                          {b.full_name} <span className="text-xs text-muted">{[b.center, b.class].filter(Boolean).join(" · ")}</span>
                        </button>
                      ))}
                    </>
                  )}
                </Field>
                <Field label="Öğretmen notu" hint="İsteğe bağlı"><Textarea rows={3} value={p.teacher_note ?? ""} onChange={set("teacher_note")} /></Field>
              </>
            )}
            {(kind === "exam" || kind === "class") && (
              <Field label="Sınav">
                <Select value={p.exam_id ?? ""} onChange={set("exam_id")}>
                  <option value="">Seçin</option>
                  {exams.data?.map((x) => <option key={x.id} value={x.id}>{x.name} · {fmtDate(x.exam_date)} · {x.center}</option>)}
                </Select>
              </Field>
            )}
            {kind === "class" && (
              <Field label="Sınıf"><Select value={p.class_id ?? ""} onChange={set("class_id")} disabled={!exam}><option value="">Seçin</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            )}
            {kind === "branch" && (
              <Field label="Ders"><Select value={p.subject_code ?? ""} onChange={set("subject_code")}><option value="">Seçin</option>{et?.subjects.filter((s) => !allowedSubj || allowedSubj.has(s.code)).map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</Select></Field>
            )}
            {(kind === "center_compare" || kind === "term") && (
              <Field label="Eğitim yılı"><Select value={p.academic_year_id ?? String(filters.yearId ?? "")} onChange={set("academic_year_id")}>{meta?.academic_years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</Select></Field>
            )}
            {kind === "term" && (
              <Field label="Merkez"><Select value={p.center_id ?? String(filters.centerId ?? "")} onChange={set("center_id")}><option value="">Tümü</option>{meta?.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            )}
            {kind === "guidance" && (
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Arama dönemi"><Select value={p.period_id ?? ""} onChange={set("period_id")}><option value="">Tarih aralığı kullan</option>{periods.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
                <Field label="Başlangıç"><Input type="date" disabled={!!p.period_id} value={p.date_from ?? ""} onChange={set("date_from")} /></Field>
                <Field label="Bitiş"><Input type="date" disabled={!!p.period_id} value={p.date_to ?? ""} onChange={set("date_to")} /></Field>
              </div>
            )}
            {kind === "monthly" && <Field label="Ay"><Input type="month" value={p.month ?? new Date().toISOString().slice(0, 7)} onChange={set("month")} /></Field>}
            {["branch", "term", "center_compare"].includes(kind) && <Notice>Sınav türü üst çubukta seçili olan türdür ({et?.name}). Farklı sınav türleri aynı raporda karıştırılmaz.</Notice>}
            <Button loading={busy} onClick={create}><FileDown className="size-4" /> Oluştur ve aç</Button>
          </CardContent>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader><div><CardTitle>Son raporlar</CardTitle><CardDescription>{me?.scope === "all" ? "Kurumdaki tüm raporlar" : "Oluşturduğunuz raporlar"}</CardDescription></div></CardHeader>
          {!list.data?.length ? <p className="px-5 pb-5 text-sm text-muted">Henüz rapor oluşturulmadı.</p> : (
            <ul className="max-h-[60vh] divide-y divide-border overflow-auto">
              {list.data.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 px-5 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2"><FileText className="size-4 shrink-0 text-muted" /><span className="truncate">{r.title}</span></span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted">{fmtDate(r.created_at)}<a className="text-primary hover:underline" href={r.url} target="_blank" rel="noopener">Aç</a></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
