"use client";

import { Copy, FileDown } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/empty";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import type { StudentFull } from "./types";

type Teacher = { id: string; full_name: string; role: string; role_name: string };

export function EditStudentDialog({ open, onOpenChange, student, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; student: StudentFull; onSaved: () => void }) {
  const { me } = useSession();
  const teachers = useApi<Teacher[]>(open ? "/users/teachers" : null);
  const [f, setF] = React.useState<Record<string, string | boolean>>({});
  const [busy, setBusy] = React.useState(false);
  const showContact = me?.role !== "branch";
  React.useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- form her açılışta öğrencinin güncel bilgileriyle doldurulur
    setF({
      full_name: student.full_name, student_no: student.student_no || "", student_no_verified: student.student_no_verified, phone: student.phone || "",
      parent_name: student.parent_name || "", parent_phone: student.parent_phone || "", advisor_id: student.advisor_id || "",
      target_net: student.target_net !== null ? String(student.target_net) : "", target_score: student.target_score !== null ? String(student.target_score) : "",
      target_school: student.target_school || "", notes: student.notes || "", is_active: student.is_active,
    });
  }, [open, student]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const num = (v: unknown) => (typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : null);
  const save = async () => {
    if (String(f.full_name || "").trim().length < 3) return toast.error("Ad soyad en az 3 karakter olmalı.");
    setBusy(true);
    try {
      await api(`/students/${student.id}`, {
        method: "PUT",
        body: {
          full_name: f.full_name, student_no: f.student_no || null, student_no_verified: !!f.student_no_verified,
          phone: showContact ? f.phone || null : student.phone ?? null, parent_name: showContact ? f.parent_name || null : student.parent_name ?? null,
          parent_phone: showContact ? f.parent_phone || null : student.parent_phone ?? null, advisor_id: f.advisor_id || null,
          target_net: num(f.target_net), target_score: num(f.target_score), target_school: f.target_school || null, notes: f.notes || null, is_active: !!f.is_active,
        },
      });
      toast.success("Öğrenci bilgileri güncellendi.");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Öğrenciyi düzenle" size="lg" footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Vazgeç</Button><Button loading={busy} onClick={save}>Kaydet</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ad soyad" className="sm:col-span-2"><Input value={String(f.full_name ?? "")} onChange={set("full_name")} /></Field>
        <Field label="Öğrenci numarası" hint="PDF'lerdeki 000000 gibi değerler güvenilir kabul edilmez."><Input value={String(f.student_no ?? "")} onChange={set("student_no")} /></Field>
        <div className="flex items-end pb-2">
          <Switch checked={!!f.student_no_verified} onCheckedChange={(v) => setF({ ...f, student_no_verified: v })} label="Numara doğrulandı (eşleştirmede kullanılır)" />
        </div>
        {showContact && (
          <>
            <Field label="Öğrenci telefonu"><Input type="tel" value={String(f.phone ?? "")} onChange={set("phone")} /></Field>
            <Field label="Veli adı"><Input value={String(f.parent_name ?? "")} onChange={set("parent_name")} /></Field>
            <Field label="Veli telefonu"><Input type="tel" value={String(f.parent_phone ?? "")} onChange={set("parent_phone")} /></Field>
          </>
        )}
        <Field label="Danışman öğretmen">
          <Select value={String(f.advisor_id ?? "")} onChange={set("advisor_id")}>
            <option value="">Atanmadı</option>
            {teachers.data?.map((t) => <option key={t.id} value={t.id}>{t.full_name} ({t.role_name})</option>)}
          </Select>
        </Field>
        <Field label="Hedef net"><Input inputMode="decimal" value={String(f.target_net ?? "")} onChange={set("target_net")} /></Field>
        <Field label="Hedef puan"><Input inputMode="decimal" value={String(f.target_score ?? "")} onChange={set("target_score")} /></Field>
        <Field label="Hedef okul / bölüm" className="sm:col-span-2"><Input value={String(f.target_school ?? "")} onChange={set("target_school")} /></Field>
        <Field label="Genel not" className="sm:col-span-2"><Textarea rows={2} value={String(f.notes ?? "")} onChange={set("notes")} /></Field>
        <Switch checked={!!f.is_active} onCheckedChange={(v) => setF({ ...f, is_active: v })} label="Aktif öğrenci" />
      </div>
    </Dialog>
  );
}

export function ReportDialog({ open, onOpenChange, studentId, examTypeId }: { open: boolean; onOpenChange: (v: boolean) => void; studentId: string; examTypeId: number }) {
  const [kind, setKind] = React.useState<"student" | "parent">("student");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const r = await api<{ id: number; url: string }>("/reports", { method: "POST", body: { kind, student_id: studentId, exam_type_id: examTypeId, teacher_note: note || null } });
      window.open(r.url, "_blank", "noopener");
      toast.success("Rapor oluşturuldu. Raporlar sayfasından tekrar indirilebilir.");
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Rapor oluşturulamadı.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="PDF rapor oluştur" footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Vazgeç</Button><Button loading={busy} onClick={create}><FileDown className="size-4" /> Oluştur ve aç</Button></>}>
      <div className="space-y-3">
        <Field label="Rapor türü">
          <Select value={kind} onChange={(e) => setKind(e.target.value as "student" | "parent")}>
            <option value="student">Öğrenci gelişim raporu</option>
            <option value="parent">Veli bilgilendirme raporu</option>
          </Select>
        </Field>
        <Field label="Öğretmen notu" hint="Rapora eklenir. İsteğe bağlı.">
          <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-muted">Rapor A4 boyutunda, kurum logosu ve sayfa numaralarıyla oluşturulur. Yalnızca sisteme kayıtlı hesaplanmış veriler kullanılır.</p>
      </div>
    </Dialog>
  );
}

export function WhatsAppDialog({ open, onOpenChange, studentId, examTypeId }: { open: boolean; onOpenChange: (v: boolean) => void; studentId: string; examTypeId: number }) {
  const q = useApi<{ text: string }>(open ? `/students/${studentId}/whatsapp` : null, { exam_type_id: examTypeId });
  const [text, setText] = React.useState("");
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sunucudan gelen taslak düzenlenebilir metne kopyalanır
    if (q.data) setText(q.data.text);
  }, [q.data]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Metin panoya kopyalandı.");
    } catch {
      toast.error("Panoya kopyalanamadı; metni seçip elle kopyalayın.");
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Veli bilgilendirme mesajı" footer={<><Button variant="secondary" onClick={() => onOpenChange(false)}>Kapat</Button><Button onClick={copy} disabled={!text}><Copy className="size-4" /> Panoya kopyala</Button></>}>
      {q.loading ? <Skeleton className="h-32" /> : q.error ? <Notice tone="danger">{q.error.message}</Notice> : (
        <div className="space-y-3">
          <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          <Notice>Sistem mesaj göndermez. Metni düzenleyip kopyalayın ve kendi WhatsApp hesabınızdan gönderin.</Notice>
        </div>
      )}
    </Dialog>
  );
}
