"use client";

import { AlertTriangle, CheckCircle2, Search } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { foldTr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { fmtNum, trDec } from "./grid-utils";
import { RowPanel } from "./row-panel";
import type { Batch, ImportRow, Summary } from "./types";
import { DECISION_LABEL, MATCH_LABEL } from "./types";

type FilterKey = "all" | "error" | "warning" | "pending" | "suspect" | "new" | "matched" | "later" | "skip" | "edited";
const FILTERS: { key: FilterKey; label: string; count: (s: Summary) => number }[] = [
  { key: "all", label: "Tümü", count: (s) => s.total },
  { key: "pending", label: "Karar bekleyen", count: (s) => s.pending },
  { key: "error", label: "Hatalı", count: (s) => s.error },
  { key: "warning", label: "Uyarılı", count: (s) => s.warnings },
  { key: "suspect", label: "Şüpheli eşleşme", count: (s) => s.suspect + s.duplicate },
  { key: "matched", label: "Eşleşen", count: (s) => s.matched },
  { key: "new", label: "Yeni öğrenci", count: (s) => s.new },
  { key: "later", label: "Sonra incele", count: (s) => s.later },
  { key: "skip", label: "Atlanan", count: (s) => s.skip },
  { key: "edited", label: "Düzeltilen", count: (s) => s.edited },
];

function pass(r: ImportRow, f: FilterKey) {
  switch (f) {
    case "all": return true;
    case "error": return r.status === "error";
    case "warning": return r.status === "warning";
    case "pending": return r.decision === "pending";
    case "suspect": return r.match_status === "suspect" || r.match_status === "duplicate";
    case "new": return r.match_status === "new";
    case "matched": return r.match_status === "matched";
    case "later": return r.decision === "later";
    case "skip": return r.decision === "skip";
    case "edited": return r.edited;
  }
}

function EditCell({ value, onSave, disabled, numeric, display }: { value: string; onSave: (v: string) => Promise<boolean>; disabled?: boolean; numeric?: boolean; display?: React.ReactNode }) {
  const [edit, setEdit] = React.useState(false);
  const [v, setV] = React.useState(value);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setV(value), [value]);
  if (!edit || disabled)
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setEdit(true)}
        className={cn("block w-full truncate rounded px-1.5 py-1 text-left hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-default disabled:hover:bg-transparent", numeric && "num text-right")}
        title={disabled ? undefined : "Düzenlemek için tıklayın"}
      >
        {display ?? (value || <span className="text-muted">—</span>)}
      </button>
    );
  const commit = async () => {
    if (v === value) return setEdit(false);
    setBusy(true);
    const ok = await onSave(v);
    setBusy(false);
    if (ok) setEdit(false);
  };
  return (
    <Input
      autoFocus
      disabled={busy}
      className={cn("h-7 px-1.5", numeric && "text-right")}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") { setV(value); setEdit(false); }
      }}
    />
  );
}

export function PreviewGrid({ batch, rows, setRows, summary, setSummary, editable }: {
  batch: Batch; rows: ImportRow[]; setRows: React.Dispatch<React.SetStateAction<ImportRow[]>>; summary: Summary; setSummary: (s: Summary) => void; editable: boolean;
}) {
  const [filter, setFilter] = React.useState<FilterKey>(summary.pending ? "pending" : "all");
  const [q, setQ] = React.useState("");
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const [open, setOpen] = React.useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const subjects = batch.parse_report?.subjects ?? [];

  const visible = rows.filter((r) => pass(r, filter) && (!q || foldTr(r.data.name || "").includes(foldTr(q))));
  const update = (r: ImportRow, s: Summary) => {
    setRows((prev) => prev.map((x) => (x.id === r.id ? r : x)));
    setSummary(s);
  };
  const saveField = (r: ImportRow, k: string) => async (val: string) => {
    try {
      const v = val.trim() === "" ? null : ["total_net", "score"].includes(k) ? val.replace(",", ".").trim() : val;
      const res = await api<{ row: ImportRow; summary: Summary }>(`/imports/${batch.id}/rows/${r.id}`, { method: "PUT", body: { changes: { [k]: v } } });
      update(res.row, res.summary);
      return true;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
      return false;
    }
  };
  const bulk = async (decision: "new" | "skip" | "later") => {
    setBulkBusy(true);
    try {
      const res = await api<{ done: number; failed: { row: number; error: string }[]; summary: Summary }>(`/imports/${batch.id}/bulk-decision`, { method: "POST", body: { row_ids: [...sel], decision } });
      const fresh = await api<Batch>(`/imports/${batch.id}`);
      setRows(fresh.rows || []);
      setSummary(res.summary);
      setSel(new Set());
      toast.success(`${res.done} satır: ${DECISION_LABEL[decision]}`);
      if (res.failed.length) toast.warning(`${res.failed.length} satır değiştirilemedi: ${res.failed.slice(0, 3).map((f) => `${f.row}. satır – ${f.error}`).join("; ")}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Toplu işlem yapılamadı.");
    } finally {
      setBulkBusy(false);
    }
  };
  const allSel = visible.length > 0 && visible.every((r) => sel.has(r.id));
  const openRow = rows.find((r) => r.id === open) ?? null;

  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div>
          <CardTitle>Okunan satırlar</CardTitle>
          <CardDescription>Hücreye tıklayarak düzeltin; satır ayrıntısı, ders değerleri, PDF görüntüsü ve eşleştirme için satır numarasına tıklayın.</CardDescription>
        </div>
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input className="pl-8" placeholder="İsimde ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </CardHeader>
      <div className="flex flex-wrap gap-1.5 border-b border-border px-5 pb-3">
        {FILTERS.map((f) => {
          const n = f.count(summary);
          if (f.key !== "all" && !n) return null;
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              aria-pressed={filter === f.key}
              className={cn("rounded-full border px-2.5 py-1 text-xs cursor-pointer", filter === f.key ? "border-primary bg-primary-soft text-primary" : "border-border text-muted hover:text-text")}
            >
              {f.label} <span className="num">{n}</span>
            </button>
          );
        })}
      </div>
      {editable && sel.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-2 px-5 py-2 text-sm">
          <span className="font-medium">{sel.size} satır seçili:</span>
          <Button size="sm" variant="secondary" loading={bulkBusy} onClick={() => bulk("new")}>Yeni öğrenci olarak ekle</Button>
          <Button size="sm" variant="secondary" loading={bulkBusy} onClick={() => bulk("later")}>Sonra incele</Button>
          <Button size="sm" variant="secondary" loading={bulkBusy} onClick={() => bulk("skip")}>Atla</Button>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Seçimi temizle</Button>
          <span className="text-xs text-muted">Eşleştirme toplu yapılamaz; her satır ayrı onaylanır.</span>
        </div>
      )}
      <div className="max-h-[65vh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
            <tr>
              {editable && (
                <th className="w-8 px-3 py-2">
                  <input type="checkbox" aria-label="Görünenleri seç" className="size-4 accent-[var(--primary)]" checked={allSel} onChange={(e) => setSel(e.target.checked ? new Set([...sel, ...visible.map((r) => r.id)]) : new Set())} />
                </th>
              )}
              <th className="px-2 py-2 text-left font-medium">#</th>
              <th className="px-2 py-2 text-left font-medium">Sf/Sat</th>
              <th className="min-w-48 px-2 py-2 text-left font-medium">Ad soyad</th>
              <th className="px-2 py-2 text-left font-medium">No</th>
              <th className="px-2 py-2 text-left font-medium">Grup</th>
              {subjects.map((s) => <th key={s.code} className="px-2 py-2 text-right font-medium" title={`${s.name} · D/Y · net`}>{s.name.split(" ")[0]}</th>)}
              <th className="px-2 py-2 text-right font-medium">Top. net</th>
              <th className="px-2 py-2 text-right font-medium">Puan</th>
              <th className="px-2 py-2 text-left font-medium">Doğrulama</th>
              <th className="px-2 py-2 text-left font-medium">Eşleştirme</th>
              <th className="px-2 py-2 text-left font-medium">Karar</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const d = r.data;
              const errFields = new Set(r.issues.filter((i) => i.level !== "info").map((i) => (i.field || "").split(".")[0]));
              const top = r.issues.find((i) => i.level === "error") || r.issues.find((i) => i.level === "warning");
              return (
                <tr key={r.id} className={cn("border-t border-border", r.status === "error" && "bg-danger-soft/40", r.decision === "skip" && "opacity-60")}>
                  {editable && (
                    <td className="px-3 py-1">
                      <input type="checkbox" aria-label={`${r.row_index + 1}. satırı seç`} className="size-4 accent-[var(--primary)]" checked={sel.has(r.id)} onChange={(e) => {
                        const n = new Set(sel);
                        if (e.target.checked) n.add(r.id); else n.delete(r.id);
                        setSel(n);
                      }} />
                    </td>
                  )}
                  <td className="px-2 py-1">
                    <button className="num font-medium text-primary hover:underline" onClick={() => setOpen(r.id)}>{r.row_index + 1}</button>
                  </td>
                  <td className="num px-2 py-1 text-xs text-muted">{r.page}/{r.line_no}</td>
                  <td className={cn("px-1 py-1", errFields.has("name") && "ring-1 ring-inset ring-warning")}>
                    <EditCell value={d.name ?? ""} disabled={!editable} onSave={saveField(r, "name")} display={<>{d.name || <span className="text-danger">Okunamadı</span>}{r.edited && <span className="ml-1 text-[10px] text-primary">düzeltildi</span>}</>} />
                  </td>
                  <td className="px-1 py-1 text-xs"><EditCell value={d.student_no ?? ""} disabled={!editable} onSave={saveField(r, "student_no")} /></td>
                  <td className="px-2 py-1 text-xs text-muted">{d.group_label || "—"}</td>
                  {subjects.map((s) => {
                    const v = d.subjects?.[s.code];
                    const bad = errFields.has(s.code);
                    return (
                      <td key={s.code} className={cn("num px-2 py-1 text-right text-xs", bad && "bg-warning-soft")}>
                        <span className="text-muted">{v?.correct ?? "?"}/{v?.wrong ?? "?"}</span> <span className="font-medium">{fmtNum(v?.net)}</span>
                      </td>
                    );
                  })}
                  <td className={cn("px-1 py-1", errFields.has("total_net") && "bg-warning-soft")}>
                    <EditCell numeric value={trDec(d.total_net)} disabled={!editable} onSave={saveField(r, "total_net")} display={fmtNum(d.total_net)} />
                  </td>
                  <td className={cn("px-1 py-1", errFields.has("score") && "bg-warning-soft")}>
                    <EditCell numeric value={trDec(d.score)} disabled={!editable} onSave={saveField(r, "score")} display={fmtNum(d.score)} />
                  </td>
                  <td className="max-w-56 px-2 py-1 text-xs">
                    {r.status === "ok" ? <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 className="size-3.5" /> Doğru</span> : (
                      <button onClick={() => setOpen(r.id)} className={cn("inline-flex items-start gap-1 text-left", r.status === "error" ? "text-danger" : "text-warning")}>
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> <span className="line-clamp-2">{top?.message}</span>
                      </button>
                    )}
                  </td>
                  <td className="px-2 py-1 text-xs">
                    <span className={cn(r.match_status === "suspect" || r.match_status === "duplicate" ? "text-warning" : r.match_status === "error" ? "text-danger" : "text-muted")}>{MATCH_LABEL[r.match_status] ?? r.match_status}</span>
                    {r.decision === "match" && r.student_id && <div className="truncate text-text">{r.candidates.find((c) => c.student_id === r.student_id)?.full_name ?? "Seçilen öğrenci"}</div>}
                    {r.decision === "pending" && r.candidates.length > 0 && <div className="text-muted">{r.candidates.length} aday</div>}
                  </td>
                  <td className="px-2 py-1">
                    <button onClick={() => setOpen(r.id)}>
                      <Badge tone={r.decision === "pending" ? "warning" : r.decision === "skip" || r.decision === "later" ? "neutral" : "primary"}>{DECISION_LABEL[r.decision] ?? r.decision}</Badge>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length && <p className="px-5 py-10 text-center text-sm text-muted">Bu filtrede satır yok.</p>}
      </div>
      {openRow && <RowPanel batch={batch} row={openRow} onClose={() => setOpen(null)} onRow={update} editable={editable} />}
    </Card>
  );
}

export function ParseReport({ batch, summary }: { batch: Batch; summary: Summary }) {
  const rep = batch.parse_report || {};
  const pages = rep.page_row_counts ?? [];
  const avg = rep.averages_check ?? [];
  const bad = avg.filter((a) => !a.ok);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="p-4">
        <div className="text-xs text-muted">Okuma</div>
        <div className="mt-1 text-sm">
          <b className="num">{summary.total}</b> öğrenci satırı, <b className="num">{batch.page_count ?? pages.length}</b> sayfa
          {pages.length > 0 && <span className="text-muted"> ({pages.join(" / ")})</span>}
        </div>
        <div className="mt-1 text-xs text-muted">Biçim: {rep.parser === "crystal_reports_lgs" ? "Crystal Reports LGS sonuç listesi" : rep.parser === "generic_table" ? "Sütun eşleştirmesiyle genel tablo" : rep.parser ?? "—"} · yanlış/doğru oranı 1/{rep.wrong_divisor ?? "?"}</div>
        {rep.warnings?.map((w, i) => <p key={i} className="mt-1 text-xs text-warning">{w}</p>)}
      </Card>
      <Card className="p-4">
        <div className="text-xs text-muted">Doğrulama</div>
        <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
          <Badge tone="danger">{summary.error} hatalı</Badge>
          <Badge tone="warning">{summary.warnings} uyarılı</Badge>
          <Badge tone="neutral">{summary.missing_info} eksik bilgili</Badge>
          <Badge tone="primary">{summary.edited} düzeltilmiş</Badge>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          <Badge tone="success">{summary.matched} eşleşen</Badge>
          <Badge tone="primary">{summary.new} yeni</Badge>
          <Badge tone="warning">{summary.suspect + summary.duplicate} şüpheli/tekrarlı</Badge>
          <Badge tone="warning">{summary.pending} karar bekliyor</Badge>
        </div>
      </Card>
      <Card className="p-4">
        <div className="text-xs text-muted">PDF ortalamaları kontrolü</div>
        {!avg.length ? (
          <p className="mt-1 text-sm text-muted">PDF'de ortalama satırı bulunamadı; karşılaştırma yapılmadı.</p>
        ) : bad.length === 0 ? (
          <p className="mt-1 inline-flex items-center gap-1 text-sm text-success"><CheckCircle2 className="size-4" /> {avg.length} ortalama PDF'teki ORTALAMALAR satırıyla uyumlu.</p>
        ) : (
          <div className="mt-1 text-sm">
            <p className="text-warning">{bad.length} ortalama farklı (eksik veya hatalı okunan satır olabilir):</p>
            <ul className="mt-1 space-y-0.5 text-xs">{bad.slice(0, 5).map((a) => <li key={a.label}>{a.label}: PDF {fmtNum(a.pdf)}, okunan {fmtNum(a.calculated)}</li>)}</ul>
          </div>
        )}
      </Card>
      {(batch.possible_duplicates?.length ?? 0) > 0 && (
        <div className="lg:col-span-3">
          <Notice tone="warning">
            Bu sınav daha önce yüklenmiş olabilir:{" "}
            {batch.possible_duplicates!.map((d) => <span key={d.exam_id}><a className="font-medium underline" href={`/sinavlar/${d.exam_id}`} target="_blank" rel="noopener">{d.name}</a> ({d.reason}) </span>)}
          </Notice>
        </div>
      )}
    </div>
  );
}
