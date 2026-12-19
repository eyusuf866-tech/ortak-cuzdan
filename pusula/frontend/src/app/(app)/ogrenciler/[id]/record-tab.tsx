"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState, Notice } from "@/components/ui/empty";
import { Field, Input, Select } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { fmt, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi, useDebounced } from "@/lib/use-api";
import type { Enrollment, StudentResp } from "./types";

type Result = { id: string; exam_id: string; exam_name: string; exam_type: string; exam_date: string; raw_name: string; net: number | null; score: number | null; center: string; group_label: string | null; source_page: number | null };
type Brief = { id: string; full_name: string; student_no: string | null; center: string | null; class: string | null };
type EnrollForm = { academic_year_id: string; center_id: string; group_id: string; class_id: string; field: string; is_active: boolean; start_date: string; end_date: string };

export function RecordTab({ data, onChanged }: { data: StudentResp; onChanged: () => void }) {
  const { can, meta, filters } = useSession();
  const router = useRouter();
  const s = data.student;
  const results = useApi<Result[]>(`/students/${s.id}/results`);
  const [enr, setEnr] = React.useState<{ id: number | null; f: EnrollForm } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [delAlias, setDelAlias] = React.useState<number | null>(null);
  const [mergeQ, setMergeQ] = React.useState("");
  const dq = useDebounced(mergeQ, 250);
  const found = useApi<Brief[]>(dq.trim().length >= 2 ? "/students/search" : null, { q: dq });
  const [mergeSrc, setMergeSrc] = React.useState<Brief | null>(null);
  const [split, setSplit] = React.useState<Set<string>>(new Set());
  const [splitName, setSplitName] = React.useState("");
  const [splitOpen, setSplitOpen] = React.useState(false);

  const openEnr = (e?: Enrollment) =>
    setEnr({
      id: e?.id ?? null,
      f: e
        ? { academic_year_id: String(e.academic_year_id), center_id: String(e.center_id), group_id: String(e.group_id), class_id: e.class_id ? String(e.class_id) : "", field: e.field || "", is_active: e.is_active, start_date: e.start_date || "", end_date: e.end_date || "" }
        : { academic_year_id: String(filters.yearId ?? meta?.academic_years.find((y) => y.is_current)?.id ?? ""), center_id: String(filters.centerId ?? ""), group_id: "", class_id: "", field: "", is_active: true, start_date: "", end_date: "" },
    });
  const saveEnr = async () => {
    if (!enr) return;
    const f = enr.f;
    if (!f.academic_year_id || !f.center_id || !f.group_id) return toast.error("Yıl, merkez ve grup zorunludur.");
    setBusy(true);
    try {
      const body = { academic_year_id: Number(f.academic_year_id), center_id: Number(f.center_id), group_id: Number(f.group_id), class_id: f.class_id ? Number(f.class_id) : null, field: f.field || null, is_active: f.is_active, start_date: f.start_date || null, end_date: f.end_date || null };
      await api(enr.id ? `/students/${s.id}/enrollments/${enr.id}` : `/students/${s.id}/enrollments`, { method: enr.id ? "PUT" : "POST", body });
      toast.success("Kayıt bilgisi kaydedildi. Geçmiş sınav sonuçları sınav tarihindeki sınıf bilgisini korur.");
      setEnr(null);
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const removeAlias = async () => {
    if (delAlias === null) return;
    try {
      await api(`/students/${s.id}/aliases/${delAlias}`, { method: "DELETE" });
      toast.success("Takma ad kaldırıldı.");
      setDelAlias(null);
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaldırılamadı.");
    }
  };
  const doMerge = async () => {
    if (!mergeSrc) return;
    setBusy(true);
    try {
      const r = await api<{ moved_results: number }>(`/students/${s.id}/merge`, { method: "POST", body: { source_id: mergeSrc.id } });
      toast.success(`${r.moved_results} sınav sonucu bu öğrenciye taşındı.`);
      setMergeSrc(null);
      setMergeQ("");
      onChanged();
      results.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Birleştirilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const doSplit = async () => {
    setBusy(true);
    try {
      const r = await api<{ new_student_id: string }>(`/students/${s.id}/split`, { method: "POST", body: { result_ids: [...split], new_full_name: splitName } });
      toast.success("Seçilen sonuçlar yeni öğrenci kaydına taşındı.");
      setSplitOpen(false);
      setSplit(new Set());
      router.push(`/ogrenciler/${r.new_student_id}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Ayrılamadı.");
    } finally {
      setBusy(false);
    }
  };
  const classes = meta?.classes.filter((c) => (!enr?.f.center_id || c.center_id === Number(enr.f.center_id)) && (!enr?.f.academic_year_id || c.academic_year_id === Number(enr.f.academic_year_id))) ?? [];

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Kayıt geçmişi</CardTitle>
            <CardDescription>Sınıf veya grup değişikliği geçmiş sınav sonuçlarını değiştirmez.</CardDescription>
          </div>
          {can("students.edit") && <Button size="sm" onClick={() => openEnr()}>Kayıt ekle</Button>}
        </CardHeader>
        {!s.enrollments.length ? (
          <EmptyState title="Kayıt bilgisi yok" />
        ) : (
          <ul className="divide-y divide-border">
            {s.enrollments.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-2 px-5 py-3 text-sm">
                <div>
                  <div className="font-medium">{e.academic_year} · {e.center}</div>
                  <div className="text-xs text-muted">{e.group}{e.class ? ` · ${e.class}` : ""}{e.field ? ` · ${e.field}` : ""}{e.start_date ? ` · ${fmtDate(e.start_date)} – ${e.end_date ? fmtDate(e.end_date) : "devam ediyor"}` : ""}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={e.is_active ? "success" : "neutral"}>{e.is_active ? "Aktif" : "Pasif"}</Badge>
                  {can("students.edit") && <Button size="sm" variant="ghost" onClick={() => openEnr(e)}>Düzenle</Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Eşleştirme adları</CardTitle>
            <CardDescription>PDF'lerde farklı yazılan adlar onaylandığında burada saklanır ve sonraki yüklemelerde otomatik eşleşir.</CardDescription>
          </div>
        </CardHeader>
        {!s.aliases.length ? (
          <p className="px-5 pb-5 text-sm text-muted">Onaylanmış alternatif ad yok.</p>
        ) : (
          <ul className="divide-y divide-border">
            {s.aliases.map((a) => (
              <li key={a.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
                <span>{a.alias} <span className="text-xs text-muted">· {a.source} · {fmtDate(a.created_at)}</span></span>
                {can("students.merge") && <Button size="sm" variant="ghost" onClick={() => setDelAlias(a.id)}>Kaldır</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {can("students.merge") && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Başka bir kaydı bu öğrenciyle birleştir</CardTitle>
              <CardDescription>Aynı kişiye ait ikinci kaydın sonuçları, notları ve hedefleri buraya taşınır. Aynı sınavda iki sonuç varsa birleştirme yapılmaz.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <Input placeholder="Ad veya öğrenci numarası ile ara…" value={mergeQ} onChange={(e) => setMergeQ(e.target.value)} />
            {found.data?.filter((b) => b.id !== s.id).map((b) => (
              <div key={b.id} className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                <span>{b.full_name} <span className="text-xs text-muted">{[b.student_no, b.center, b.class].filter(Boolean).join(" · ")}</span></span>
                <Button size="sm" variant="secondary" onClick={() => setMergeSrc(b)}>Birleştir</Button>
              </div>
            ))}
            {found.data && dq.length >= 2 && !found.data.filter((b) => b.id !== s.id).length && <p className="text-xs text-muted">Sonuç yok.</p>}
          </CardContent>
        </Card>
      )}

      {can("students.merge") && (
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Yanlış birleşen sonuçları ayır</CardTitle>
              <CardDescription>Başka bir öğrenciye ait olduğu anlaşılan sonuçları seçin; yeni bir öğrenci kaydına taşınır.</CardDescription>
            </div>
            <Button size="sm" variant="secondary" disabled={!split.size || split.size === results.data?.length} onClick={() => { setSplitName(""); setSplitOpen(true); }}>
              Seçilenleri ayır ({split.size})
            </Button>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="w-10 px-4 py-2" />
                  <th className="px-4 py-2 text-left font-medium">Sınav</th>
                  <th className="px-4 py-2 text-left font-medium">PDF'teki ad</th>
                  <th className="px-4 py-2 text-left font-medium">Merkez / grup</th>
                  <th className="px-4 py-2 text-right font-medium">Net</th>
                  <th className="px-4 py-2 text-right font-medium">Puan</th>
                  <th className="px-4 py-2 text-right font-medium">Kaynak sayfa</th>
                </tr>
              </thead>
              <tbody>
                {results.data?.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-4 py-2">
                      <input type="checkbox" className="size-4 accent-[var(--primary)]" aria-label={`${r.exam_name} sonucunu seç`} checked={split.has(r.id)} onChange={(e) => {
                        const n = new Set(split);
                        if (e.target.checked) n.add(r.id); else n.delete(r.id);
                        setSplit(n);
                      }} />
                    </td>
                    <td className="px-4 py-2">{r.exam_name} <span className="text-xs text-muted">{r.exam_type} · {fmtDate(r.exam_date)}</span></td>
                    <td className="px-4 py-2">{r.raw_name}</td>
                    <td className="px-4 py-2 text-muted">{r.center}{r.group_label ? ` · ${r.group_label}` : ""}</td>
                    <td className="num px-4 py-2 text-right">{fmt(r.net)}</td>
                    <td className="num px-4 py-2 text-right">{fmt(r.score)}</td>
                    <td className="num px-4 py-2 text-right">{r.source_page ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Dialog open={!!enr} onOpenChange={(v) => !v && setEnr(null)} title={enr?.id ? "Kaydı düzenle" : "Yeni kayıt"} footer={<><Button variant="secondary" onClick={() => setEnr(null)}>Vazgeç</Button><Button loading={busy} onClick={saveEnr}>Kaydet</Button></>}>
        {enr && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Eğitim yılı">
              <Select value={enr.f.academic_year_id} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, academic_year_id: e.target.value, class_id: "" } })}>
                <option value="">Seçin</option>
                {meta?.academic_years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
              </Select>
            </Field>
            <Field label="Merkez">
              <Select value={enr.f.center_id} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, center_id: e.target.value, class_id: "" } })}>
                <option value="">Seçin</option>
                {meta?.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Grup">
              <Select value={enr.f.group_id} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, group_id: e.target.value } })}>
                <option value="">Seçin</option>
                {meta?.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </Select>
            </Field>
            <Field label="Sınıf">
              <Select value={enr.f.class_id} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, class_id: e.target.value } })}>
                <option value="">Sınıf yok</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Alan" hint="YKS için: Sayısal, EA, Sözel, Dil">
              <Input value={enr.f.field} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, field: e.target.value } })} />
            </Field>
            <Field label="Durum">
              <Select value={enr.f.is_active ? "1" : "0"} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, is_active: e.target.value === "1" } })}>
                <option value="1">Aktif</option>
                <option value="0">Pasif</option>
              </Select>
            </Field>
            <Field label="Başlangıç"><Input type="date" value={enr.f.start_date} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, start_date: e.target.value } })} /></Field>
            <Field label="Bitiş"><Input type="date" value={enr.f.end_date} onChange={(e) => setEnr({ ...enr, f: { ...enr.f, end_date: e.target.value } })} /></Field>
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={delAlias !== null} onOpenChange={(v) => !v && setDelAlias(null)} title="Takma ad kaldırılsın mı?" description="Bu ad sonraki yüklemelerde otomatik eşleşmez; elle onay gerekir." danger confirmText="Kaldır" onConfirm={removeAlias} />
      <ConfirmDialog
        open={!!mergeSrc}
        onOpenChange={(v) => !v && setMergeSrc(null)}
        title="Kayıtlar birleştirilsin mi?"
        description={<>“{mergeSrc?.full_name}” kaydının tüm sınav sonuçları, notları ve hedefleri “{s.full_name}” kaydına taşınacak; eski kayıt çöp kutusuna alınacak. Yanlış birleştirme “ayır” ile düzeltilebilir.</>}
        confirmText="Birleştir"
        loading={busy}
        onConfirm={doMerge}
      />
      <Dialog open={splitOpen} onOpenChange={setSplitOpen} title="Sonuçları yeni öğrenciye ayır" description={`${split.size} sonuç taşınacak.`} footer={<><Button variant="secondary" onClick={() => setSplitOpen(false)}>Vazgeç</Button><Button loading={busy} disabled={splitName.trim().length < 3} onClick={doSplit}>Ayır</Button></>}>
        <Field label="Yeni öğrencinin adı soyadı"><Input autoFocus value={splitName} onChange={(e) => setSplitName(e.target.value)} /></Field>
        <div className="mt-3"><Notice tone="warning">Bu öğrencinin uyarıları yeniden hesaplanır.</Notice></div>
      </Dialog>
    </div>
  );
}
