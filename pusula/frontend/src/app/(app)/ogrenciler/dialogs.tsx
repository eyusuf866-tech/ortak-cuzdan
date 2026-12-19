"use client";

import { Download, Upload } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/empty";
import { Field, Input, Select } from "@/components/ui/input";
import { api, ApiError, downloadUrl } from "@/lib/api";
import { useSession } from "@/lib/session";

export function StudentCreateDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; onCreated: (id: string) => void }) {
  const { meta, filters } = useSession();
  const [form, setForm] = React.useState({ full_name: "", student_no: "", center_id: "", group_id: "", class_id: "", phone: "", parent_name: "", parent_phone: "" });
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) setForm((f) => ({ ...f, center_id: f.center_id || String(filters.centerId ?? meta.centers[0]?.id ?? "") }));
  }, [open, filters.centerId, meta.centers]);
  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));
  const classes = meta.classes.filter((c) => String(c.center_id) === form.center_id && c.academic_year_id === filters.yearId);

  async function save() {
    if (form.full_name.trim().split(/\s+/).length < 2) return toast.error("Ad ve soyad girin.");
    if (!form.center_id || !form.group_id) return toast.error("Merkez ve grup seçin.");
    setSaving(true);
    try {
      const r = await api<{ id: string }>("/students", {
        method: "POST",
        body: {
          full_name: form.full_name,
          student_no: form.student_no || null,
          phone: form.phone || null,
          parent_name: form.parent_name || null,
          parent_phone: form.parent_phone || null,
          enrollment: { academic_year_id: filters.yearId, center_id: Number(form.center_id), group_id: Number(form.group_id), class_id: form.class_id ? Number(form.class_id) : null },
        },
      });
      toast.success("Öğrenci eklendi.");
      onOpenChange(false);
      onCreated(r.id);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Öğrenci ekle"
      description="Öğrenci seçili eğitim yılına kaydedilir."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Vazgeç</Button>
          <Button onClick={save} loading={saving}>Kaydet</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ad soyad" className="sm:col-span-2"><Input value={form.full_name} onChange={(e) => set({ full_name: e.target.value })} autoFocus /></Field>
        <Field label="Öğrenci no" hint="Bilinmiyorsa boş bırakın."><Input value={form.student_no} onChange={(e) => set({ student_no: e.target.value })} /></Field>
        <Field label="Merkez">
          <Select value={form.center_id} onChange={(e) => set({ center_id: e.target.value, class_id: "" })}>
            {meta.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Grup">
          <Select value={form.group_id} onChange={(e) => set({ group_id: e.target.value })}>
            <option value="">Seçin</option>
            {meta.groups.filter((g) => g.is_active).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </Select>
        </Field>
        <Field label="Sınıf">
          <Select value={form.class_id} onChange={(e) => set({ class_id: e.target.value })}>
            <option value="">Sınıf yok</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Telefon"><Input value={form.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" /></Field>
        <Field label="Veli adı"><Input value={form.parent_name} onChange={(e) => set({ parent_name: e.target.value })} /></Field>
        <Field label="Veli telefonu"><Input value={form.parent_phone} onChange={(e) => set({ parent_phone: e.target.value })} inputMode="tel" /></Field>
      </div>
    </Dialog>
  );
}

type PreviewRow = { row: number; full_name: string; errors: string[]; warnings?: string[]; action: "create" | "update" | "skip"; student_no: string | null };

export function StudentImportDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) {
  const { filters } = useSession();
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<PreviewRow[] | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFile(null);
      setPreview(null);
    }
  }, [open]);

  async function doPreview(f: File) {
    setFile(f);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const r = await api<{ rows: PreviewRow[] }>("/students/import/preview", { method: "POST", body: fd, query: { academic_year_id: filters.yearId } });
      setPreview(r.rows);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Dosya okunamadı.");
      setFile(null);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api<{ created: number; updated: number; skipped: number }>("/students/import/commit", { method: "POST", body: fd, query: { academic_year_id: filters.yearId } });
      toast.success(`${r.created} öğrenci eklendi, ${r.updated} güncellendi, ${r.skipped} satır atlandı.`);
      onOpenChange(false);
      onDone();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Aktarım başarısız.");
    } finally {
      setBusy(false);
    }
  }

  const counts = preview ? { create: preview.filter((r) => r.action === "create").length, update: preview.filter((r) => r.action === "update").length, skip: preview.filter((r) => r.action === "skip").length } : null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Excel ile öğrenci aktarımı"
      description="Şablonu indirip doldurun. Aynı merkezde aynı isimde tek öğrenci varsa bilgileri güncellenir; boş bırakılan hücreler mevcut bilgiyi silmez."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Vazgeç</Button>
          <Button onClick={commit} disabled={!preview || !counts || counts.create + counts.update === 0} loading={busy && !!preview}>
            Aktar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => downloadUrl("/students/import/template.xlsx")}>
            <Download /> Şablonu indir
          </Button>
          <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-[13px] hover:bg-surface-2">
            <Upload className="size-4" /> {file ? file.name : "Excel dosyası seç"}
            <input type="file" accept=".xlsx" className="sr-only" onChange={(e) => e.target.files?.[0] && doPreview(e.target.files[0])} />
          </label>
          {busy && !preview && <span className="text-xs text-muted">Okunuyor…</span>}
        </div>
        {counts && (
          <Notice>
            {counts.create} yeni öğrenci · {counts.update} güncelleme · {counts.skip} atlanacak satır
          </Notice>
        )}
        {preview && (
          <div className="max-h-80 overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left">Satır</th>
                  <th className="px-3 py-2 text-left">Ad soyad</th>
                  <th className="px-3 py-2 text-left">İşlem</th>
                  <th className="px-3 py-2 text-left">Not</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((r) => (
                  <tr key={r.row} className="border-t border-border">
                    <td className="num px-3 py-1.5 text-muted">{r.row}</td>
                    <td className="px-3 py-1.5">{r.full_name || "—"}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={r.action === "create" ? "success" : r.action === "update" ? "primary" : "danger"}>
                        {r.action === "create" ? "Yeni" : r.action === "update" ? "Güncelle" : "Atla"}
                      </Badge>
                    </td>
                    <td className="px-3 py-1.5 text-xs text-muted">{[...r.errors, ...(r.warnings || [])].join(" ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  );
}
