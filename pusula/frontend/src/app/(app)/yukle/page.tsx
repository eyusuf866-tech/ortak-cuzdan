"use client";

import { Check, FileUp, RotateCcw, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, Notice } from "@/components/ui/empty";
import { PageSkeleton } from "@/components/ui/skeleton";
import { api, ApiError, uploadWithProgress } from "@/lib/api";
import { fmtBytes, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { MappingStep } from "./mapping";
import { emptyMeta, MetaForm, metaErrors, metaFromBatch, metaPayload, type Meta } from "./meta-step";
import { ParseReport, PreviewGrid } from "./preview";
import type { Batch, ImportRow, Summary } from "./types";

const STEPS = ["Sınav bilgileri", "Dosya yükleme", "Önizleme ve düzeltme", "Onay"];

function Stepper({ step }: { step: number }) {
  return (
    <ol className="mb-6 flex flex-wrap items-center gap-2 text-sm">
      {STEPS.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span className={cn("flex size-6 items-center justify-center rounded-full border text-xs font-medium", i < step ? "border-primary bg-primary text-white" : i === step ? "border-primary text-primary" : "border-border text-muted")}>
            {i < step ? <Check className="size-3.5" /> : i + 1}
          </span>
          <span className={cn(i === step ? "font-medium" : "text-muted")}>{s}</span>
          {i < STEPS.length - 1 && <span className="mx-1 h-px w-8 bg-border" />}
        </li>
      ))}
    </ol>
  );
}

type CommitRes = { exam_id: string; results: number; new_students: number; skipped: number };

export default function UploadPage() {
  const { can, filters, meta: sm, reloadMeta } = useSession();
  const router = useRouter();
  const [step, setStep] = React.useState(0);
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [showErr, setShowErr] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [drag, setDrag] = React.useState(false);
  const [progress, setProgress] = React.useState<number | null>(null);
  const [dup, setDup] = React.useState<{ message: string; batch_id: string; status: string } | null>(null);
  const [batch, setBatch] = React.useState<Batch | null>(null);
  const [rows, setRows] = React.useState<ImportRow[]>([]);
  const [summary, setSummary] = React.useState<Summary | null>(null);
  const [committing, setCommitting] = React.useState(false);
  const [result, setResult] = React.useState<CommitRes | null>(null);
  const [confirmUndo, setConfirmUndo] = React.useState(false);
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const [loadingBatch, setLoadingBatch] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- oturum yüklendiğinde formun ilk değerleri bir kez atanır
    if (!meta && sm) setMeta(emptyMeta(filters));
  }, [sm, filters, meta]);

  const loadBatch = React.useCallback(async (id: string) => {
    setLoadingBatch(true);
    try {
      const b = await api<Batch>(`/imports/${id}`);
      setBatch(b);
      setRows(b.rows || []);
      setSummary(b.summary);
      setMeta(metaFromBatch(b.exam_meta));
      setStep(b.status === "committed" ? 3 : 2);
      if (b.status === "committed" && b.exam_id) setResult({ exam_id: b.exam_id, results: b.summary.committed_results ?? 0, new_students: 0, skipped: b.summary.skipped ?? 0 });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Aktarım açılamadı.");
    } finally {
      setLoadingBatch(false);
    }
  }, []);

  React.useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("aktarim");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (id) loadBatch(id);
  }, [loadBatch]);

  if (!can("imports.manage")) return <EmptyState title="Sınav yükleme yetkiniz yok" description="Bu işlem için kurum yöneticisine başvurun." />;
  if (!meta || loadingBatch) return <PageSkeleton />;

  const errs = metaErrors(meta, false);
  const commitErrs = metaErrors(meta, true);
  const editable = batch?.status === "parsed";

  const pickFile = (f: File | undefined | null) => {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") return toast.error("Yalnızca PDF dosyası yüklenebilir.");
    setDup(null);
    setFile(f);
  };
  const upload = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("meta", JSON.stringify(metaPayload(meta)));
    setProgress(0);
    setDup(null);
    try {
      const b = await uploadWithProgress<Batch>("/imports", fd, setProgress);
      const full = await api<Batch>(`/imports/${b.id}`);
      setBatch(full);
      setRows(full.rows || []);
      setSummary(full.summary);
      setStep(2);
      window.history.replaceState(null, "", `/yukle?aktarim=${b.id}`);
      if (full.status === "needs_mapping") toast.warning("PDF biçimi tanınmadı; sütunları eşleştirmeniz gerekiyor.");
      else toast.success(`${full.summary.total} satır okundu.`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const d = (e.data as { detail?: { message: string; batch_id: string; status: string } } | null)?.detail;
        if (d?.batch_id) setDup(d);
        else toast.error(e.message);
      } else toast.error(e instanceof ApiError ? e.message : "Yükleme başarısız.");
    } finally {
      setProgress(null);
    }
  };
  const saveMetaIfNeeded = async () => {
    if (!batch) return;
    const p = metaPayload(meta);
    await api(`/imports/${batch.id}/meta`, { method: "PUT", body: { meta: p } });
  };
  const commit = async () => {
    if (!batch) return;
    setCommitting(true);
    try {
      await saveMetaIfNeeded();
      const r = await api<CommitRes>(`/imports/${batch.id}/commit`, { method: "POST" });
      setResult(r);
      setBatch({ ...batch, status: "committed", exam_id: r.exam_id });
      reloadMeta();
      toast.success("Sınav kaydedildi.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setCommitting(false);
    }
  };
  const undo = async () => {
    if (!batch) return;
    try {
      await api(`/imports/${batch.id}/rollback`, { method: "POST" });
      toast.success("Aktarım geri alındı; sınav ve oluşturulan öğrenciler kaldırıldı.");
      setConfirmUndo(false);
      router.push("/aktarimlar");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Geri alınamadı.");
    }
  };
  const discard = async () => {
    if (!batch) return;
    try {
      await api(`/imports/${batch.id}/discard`, { method: "POST" });
      toast.success("Aktarım iptal edildi. Hiçbir sonuç kaydedilmedi.");
      setConfirmDiscard(false);
      setBatch(null);
      setRows([]);
      setSummary(null);
      setFile(null);
      setStep(1);
      window.history.replaceState(null, "", "/yukle");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "İptal edilemedi.");
    }
  };

  const et = sm?.exam_types.find((t) => String(t.id) === meta.exam_type_id);
  const subjects = batch?.parse_report?.subjects ?? et?.subjects.map((s) => ({ code: s.code, name: s.name, question_count: s.question_count })) ?? [];

  return (
    <div>
      <PageHeader title="Sınav yükle" description="PDF sonuç listesini yükleyin; okunan değerleri kontrol edip onaylamadan hiçbir şey kaydedilmez." />
      <Stepper step={step} />

      {step === 0 && (
        <Card>
          <CardHeader><div><CardTitle>Sınav bilgileri</CardTitle><CardDescription>Sınav adı ve tarihi önizlemeden sonra da değiştirilebilir.</CardDescription></div></CardHeader>
          <CardContent>
            <MetaForm value={meta} onChange={setMeta} errors={showErr ? errs : {}} />
            <div className="mt-6 flex justify-end">
              <Button onClick={() => (Object.keys(errs).length ? setShowErr(true) : setStep(1))}>Devam</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <CardHeader><div><CardTitle>PDF dosyası</CardTitle><CardDescription>Desteklenen biçim: Crystal Reports ile üretilmiş LGS sonuç listesi (yatay A4). Tanınmayan biçimlerde sütun eşleştirme ekranı açılır.</CardDescription></div></CardHeader>
          <CardContent className="space-y-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); pickFile(e.dataTransfer.files?.[0]); }}
              className={cn("flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-12 text-center transition-colors", drag ? "border-primary bg-primary-soft" : "border-border hover:border-primary/50")}
            >
              <FileUp className="size-8 text-muted" />
              <p className="mt-3 text-sm font-medium">PDF dosyasını buraya sürükleyin veya seçmek için tıklayın</p>
              <p className="mt-1 text-xs text-muted">Dosya sunucuda saklanır, Git deposuna ve yapay zekâ servislerine gönderilmez.</p>
              <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
            </div>
            {file && (
              <div className="flex items-center justify-between rounded-md border border-border px-4 py-3 text-sm">
                <span><b>{file.name}</b> <span className="text-muted">· {fmtBytes(file.size)}</span></span>
                {progress === null && <Button size="sm" variant="ghost" onClick={() => setFile(null)}>Kaldır</Button>}
              </div>
            )}
            {progress !== null && (
              <div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} /></div>
                <p className="mt-1 text-xs text-muted">{progress < 100 ? `Yükleniyor… %${progress}` : "PDF okunuyor ve satırlar doğrulanıyor…"}</p>
              </div>
            )}
            {dup && (
              <Notice tone="warning">
                {dup.message} <Link className="font-medium underline" href={`/yukle?aktarim=${dup.batch_id}`} onClick={() => loadBatch(dup.batch_id)}>Önceki aktarımı aç</Link>
              </Notice>
            )}
            <div className="flex justify-between">
              <Button variant="secondary" onClick={() => setStep(0)}>Geri</Button>
              <Button disabled={!file} loading={progress !== null} onClick={upload}><Upload className="size-4" /> Yükle ve oku</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step >= 2 && batch && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <b>{batch.file_name}</b> <span className="text-muted">· {fmtBytes(batch.file_size)} · yüklendi {fmtDate(batch.created_at)}</span>
                <div className="text-xs text-muted">{et?.name} · {sm?.centers.find((c) => String(c.id) === meta.center_id)?.name} · {sm?.academic_years.find((y) => String(y.id) === meta.academic_year_id)?.name}</div>
              </div>
              {batch.status === "parsed" && step === 2 && <Button variant="danger-outline" size="sm" onClick={() => setConfirmDiscard(true)}>Aktarımı iptal et</Button>}
            </div>
          </Card>

          {batch.status === "needs_mapping" && (
            <MappingStep batch={batch} subjects={subjects} onMapped={(b) => { setBatch(b); setRows(b.rows || []); setSummary(b.summary); }} />
          )}
          {(batch.status === "discarded" || batch.status === "rolled_back") && (
            <Notice tone="warning">Bu aktarım {batch.status === "discarded" ? "iptal edilmiş" : `geri alınmış (${fmtDate(batch.rolled_back_at)})`}. Aynı dosyayı yeniden yükleyebilirsiniz.</Notice>
          )}

          {step === 2 && batch.status === "parsed" && summary && (
            <>
              <ParseReport batch={batch} summary={summary} />
              <PreviewGrid batch={batch} rows={rows} setRows={setRows} summary={summary} setSummary={setSummary} editable={!!editable} />
              <div className="flex flex-wrap items-center justify-end gap-3">
                {summary.pending > 0 && <span className="text-sm text-warning">{summary.pending} satır için karar verilmeli (eşleştir, yeni, sonra incele veya atla).</span>}
                <Button disabled={summary.pending > 0} onClick={() => setStep(3)}>Onaya geç</Button>
              </div>
            </>
          )}

          {step === 3 && summary && batch.status === "parsed" && (
            <Card>
              <CardHeader><div><CardTitle>Onay</CardTitle><CardDescription>Tüm satırlar tek işlemde kaydedilir; herhangi bir hata olursa hiçbir şey yazılmaz.</CardDescription></div></CardHeader>
              <CardContent className="space-y-5">
                <MetaForm value={meta} onChange={setMeta} errors={commitErrs} lockCore />
                <div className="grid gap-3 sm:grid-cols-4">
                  {[
                    ["Kaydedilecek sonuç", summary.total - summary.skip - summary.later],
                    ["Mevcut öğrenciyle eşleşen", rows.filter((r) => r.decision === "match").length],
                    ["Oluşturulacak yeni öğrenci", rows.filter((r) => r.decision === "new").length],
                    ["Atlanan / sonra incelenecek", summary.skip + summary.later],
                  ].map(([l, v]) => (
                    <div key={l as string} className="rounded-md bg-surface-2 px-4 py-3">
                      <div className="text-xs text-muted">{l}</div>
                      <div className="num mt-0.5 text-xl font-semibold">{v}</div>
                    </div>
                  ))}
                </div>
                {summary.warnings > 0 && <Notice tone="warning">{summary.warnings} satırda uyarı var. Uyarılı satırlar PDF'teki değerlerle kaydedilir; hesaplanan değerler ayrıca saklanır.</Notice>}
                {(batch.possible_duplicates?.length ?? 0) > 0 && <Notice tone="warning">Benzer bir sınav zaten kayıtlı olabilir. Önizleme adımındaki uyarıyı kontrol edin.</Notice>}
                <div className="flex justify-between">
                  <Button variant="secondary" onClick={() => setStep(2)}>Önizlemeye dön</Button>
                  <Button loading={committing} disabled={Object.keys(commitErrs).length > 0} onClick={commit}>Sınavı kaydet</Button>
                </div>
              </CardContent>
            </Card>
          )}

          {batch.status === "committed" && result && (
            <Card className="p-6">
              <div className="flex items-start gap-3">
                <span className="flex size-9 items-center justify-center rounded-full bg-success-soft text-success"><Check className="size-5" /></span>
                <div className="flex-1">
                  <h2 className="text-base font-semibold">Sınav kaydedildi</h2>
                  <p className="mt-1 text-sm text-muted">
                    {result.results} sonuç kaydedildi{result.new_students ? `, ${result.new_students} yeni öğrenci oluşturuldu` : ""}{result.skipped ? `, ${result.skipped} satır kaydedilmedi` : ""}. Erken uyarı kuralları arka planda yeniden çalıştırılıyor.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button asChild><Link href={`/sinavlar/${result.exam_id}`}>Sınav analizine git</Link></Button>
                    <Button variant="secondary" onClick={() => { setBatch(null); setRows([]); setSummary(null); setFile(null); setResult(null); setMeta(emptyMeta(filters)); setStep(0); window.history.replaceState(null, "", "/yukle"); }}>Yeni sınav yükle</Button>
                    <Button variant="danger-outline" onClick={() => setConfirmUndo(true)}><RotateCcw className="size-4" /> Aktarımı geri al</Button>
                  </div>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      <ConfirmDialog open={confirmUndo} onOpenChange={setConfirmUndo} title="Aktarım geri alınsın mı?" description="Bu sınav, sonuçları ve bu aktarımla oluşturulan öğrenciler, takma adlar ve kayıtlar silinir. Diğer sınavlar etkilenmez." danger confirmText="Geri al" onConfirm={undo} />
      <ConfirmDialog open={confirmDiscard} onOpenChange={setConfirmDiscard} title="Aktarım iptal edilsin mi?" description="Okunan satırlar ve yaptığınız düzeltmeler kaydedilmeden silinir." danger confirmText="İptal et" onConfirm={discard} />
    </div>
  );
}
