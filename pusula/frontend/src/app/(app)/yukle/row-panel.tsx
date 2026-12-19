"use client";

import { ExternalLink } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/empty";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError, buildUrl } from "@/lib/api";
import { fmtNum, trDec } from "./grid-utils";
import type { Batch, ImportRow, Summary } from "./types";
import { DECISION_LABEL, MATCH_LABEL } from "./types";

type Brief = { id: string; full_name: string; student_no: string | null; center: string | null; class: string | null };

export function RowPanel({ batch, row, onClose, onRow, editable }: { batch: Batch; row: ImportRow | null; onClose: () => void; onRow: (r: ImportRow, s: Summary) => void; editable: boolean }) {
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [subs, setSubs] = React.useState<Record<string, { correct: string; wrong: string; net: string; percent: string }>>({});
  const [busy, setBusy] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [found, setFound] = React.useState<Brief[]>([]);
  const subjects = React.useMemo(() => batch.parse_report?.subjects ?? [], [batch.parse_report]);

  React.useEffect(() => {
    if (!row) return;
    const d = row.data;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seçilen satır değişince düzenleme taslağı yeniden doldurulur
    setDraft({ name: d.name ?? "", student_no: d.student_no ?? "", group_label: d.group_label ?? "", total_net: trDec(d.total_net), score: trDec(d.score) });
    setSubs(Object.fromEntries(subjects.map((s) => {
      const v = d.subjects?.[s.code];
      return [s.code, { correct: v?.correct?.toString() ?? "", wrong: v?.wrong?.toString() ?? "", net: trDec(v?.net), percent: trDec(v?.percent) }];
    })));
    setQ("");
    setFound([]);
  }, [row, subjects]);

  React.useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => api<Brief[]>("/students/search", { query: { q } }).then(setFound).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  if (!row) return null;
  const d = row.data;
  const comp = d.computed?.subjects ?? {};

  const save = async () => {
    const changes: Record<string, unknown> = {};
    for (const k of ["name", "student_no", "group_label", "total_net", "score"]) {
      const raw = (d as unknown as Record<string, string | null>)[k];
      const before = k === "total_net" || k === "score" ? trDec(raw) : raw ?? "";
      if (draft[k] !== before) changes[k] = draft[k] === "" ? null : draft[k];
    }
    const sc: Record<string, Record<string, unknown>> = {};
    for (const s of subjects) {
      const v = d.subjects?.[s.code];
      const nw = subs[s.code];
      if (!nw) continue;
      const one: Record<string, unknown> = {};
      if (nw.correct !== (v?.correct?.toString() ?? "")) one.correct = nw.correct === "" ? null : Number(nw.correct);
      if (nw.wrong !== (v?.wrong?.toString() ?? "")) one.wrong = nw.wrong === "" ? null : Number(nw.wrong);
      if (nw.net !== trDec(v?.net)) one.net = nw.net === "" ? null : nw.net.replace(",", ".");
      if (nw.percent !== trDec(v?.percent)) one.percent = nw.percent === "" ? null : nw.percent.replace(",", ".");
      if (Object.keys(one).length) sc[s.code] = one;
    }
    if (Object.keys(sc).length) changes.subjects = sc;
    if (!Object.keys(changes).length) return toast.info("Değişiklik yok.");
    for (const k of ["total_net", "score"]) if (typeof changes[k] === "string") changes[k] = (changes[k] as string).replace(",", ".");
    setBusy(true);
    try {
      const r = await api<{ row: ImportRow; summary: Summary }>(`/imports/${batch.id}/rows/${row.id}`, { method: "PUT", body: { changes } });
      onRow(r.row, r.summary);
      toast.success("Satır güncellendi ve yeniden doğrulandı. Orijinal PDF değeri ayrıca saklanır.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const decide = async (decision: string, student_id?: string) => {
    setBusy(true);
    try {
      const r = await api<{ row: ImportRow; summary: Summary }>(`/imports/${batch.id}/rows/${row.id}/decision`, { method: "POST", body: { decision, student_id } });
      onRow(r.row, r.summary);
      toast.success(`Karar: ${DECISION_LABEL[decision]}`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const img = buildUrl(`/imports/${batch.id}/pages/${row.page}.png`, row.bbox ? { highlight: row.bbox.join(",") } : undefined);
  const hasError = row.status === "error";

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`${row.row_index + 1}. satır · ${d.name || "Adsız"}`} description={`PDF sayfa ${row.page}, satır ${row.line_no}`} size="xl">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          {row.issues.length > 0 && (
            <ul className="space-y-1.5">
              {row.issues.map((i, k) => (
                <li key={k} className="flex gap-2 text-sm">
                  <Badge tone={i.level === "error" ? "danger" : i.level === "warning" ? "warning" : "neutral"}>{i.level === "error" ? "Hata" : i.level === "warning" ? "Uyarı" : "Bilgi"}</Badge>
                  <span>{i.message}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ad soyad" className="col-span-2"><Input disabled={!editable} value={draft.name ?? ""} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Öğrenci no"><Input disabled={!editable} value={draft.student_no ?? ""} onChange={(e) => setDraft({ ...draft, student_no: e.target.value })} /></Field>
            <Field label="Grup (PDF)"><Input disabled={!editable} value={draft.group_label ?? ""} onChange={(e) => setDraft({ ...draft, group_label: e.target.value })} /></Field>
            <Field label="Toplam net (PDF)" hint={d.computed?.total_net ? `Hesaplanan: ${fmtNum(d.computed.total_net)}` : undefined}>
              <Input disabled={!editable} inputMode="decimal" value={draft.total_net ?? ""} onChange={(e) => setDraft({ ...draft, total_net: e.target.value })} />
            </Field>
            <Field label="Puan"><Input disabled={!editable} inputMode="decimal" value={draft.score ?? ""} onChange={(e) => setDraft({ ...draft, score: e.target.value })} /></Field>
          </div>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Ders</th>
                  <th className="px-2 py-2 text-left font-medium">D</th>
                  <th className="px-2 py-2 text-left font-medium">Y</th>
                  <th className="px-2 py-2 text-left font-medium">B</th>
                  <th className="px-2 py-2 text-left font-medium">Net (PDF)</th>
                  <th className="px-2 py-2 text-left font-medium">Hesap</th>
                  <th className="px-2 py-2 text-left font-medium">% (PDF)</th>
                </tr>
              </thead>
              <tbody>
                {subjects.map((s) => {
                  const v = subs[s.code] ?? { correct: "", wrong: "", net: "", percent: "" };
                  const c = comp[s.code] ?? {};
                  const inp = (k: keyof typeof v, w = "w-14") => (
                    <Input disabled={!editable} aria-label={`${s.name} ${k}`} className={`h-7 px-1.5 ${w}`} value={v[k]} onChange={(e) => setSubs({ ...subs, [s.code]: { ...v, [k]: e.target.value } })} />
                  );
                  return (
                    <tr key={s.code} className="border-t border-border">
                      <td className="px-3 py-1.5">{s.name} <span className="text-xs text-muted">({s.question_count})</span></td>
                      <td className="px-2 py-1.5">{inp("correct", "w-12")}</td>
                      <td className="px-2 py-1.5">{inp("wrong", "w-12")}</td>
                      <td className="num px-2 py-1.5 text-muted">{c.blank ?? "—"}</td>
                      <td className="px-2 py-1.5">{inp("net", "w-16")}</td>
                      <td className="num px-2 py-1.5 text-muted">{fmtNum(c.net)}{c.clamped_negative ? " *" : ""}</td>
                      <td className="px-2 py-1.5">{inp("percent", "w-16")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {Object.values(comp).some((c) => c.clamped_negative) && <p className="text-xs text-muted">* Hesaplanan net negatif; PDF bu dersi 0 olarak vermiş. PDF değeri korunur, hesaplanan değer ayrıca saklanır.</p>}
          {editable && <Button loading={busy} onClick={save}>Değişiklikleri kaydet ve doğrula</Button>}
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">PDF'ten okunan ham metin</summary>
            <pre className="mt-1 whitespace-pre-wrap rounded bg-surface-2 p-2 font-mono">{row.raw_text}</pre>
          </details>
        </div>

        <div className="space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="font-medium">Öğrenci eşleştirmesi</span>
              <span className="flex gap-1.5">
                <Badge tone="outline">{MATCH_LABEL[row.match_status] ?? row.match_status}</Badge>
                <Badge tone={row.decision === "pending" ? "warning" : "primary"}>{DECISION_LABEL[row.decision] ?? row.decision}</Badge>
              </span>
            </div>
            {d.match_note && <p className="mb-2 text-xs text-muted">{d.match_note}</p>}
            {hasError && <Notice tone="danger">Hatalı satır eşleştirilemez. Değerleri düzeltin veya satırı atlayın.</Notice>}
            {row.candidates.length > 0 && (
              <ul className="space-y-1.5">
                {row.candidates.map((c) => (
                  <li key={c.student_id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{c.full_name} <span className="num text-xs text-muted">benzerlik %{fmtNum(c.score, 0)}</span></div>
                      <div className="text-xs text-muted">{[c.student_no, c.center, c.group, c.class].filter(Boolean).join(" · ")}{c.in_scope ? "" : " · başka merkez/yıl"}</div>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <a href={`/ogrenciler/${c.student_id}`} target="_blank" rel="noopener" className="rounded p-1.5 text-muted hover:bg-surface-2" aria-label="Profili yeni sekmede aç"><ExternalLink className="size-4" /></a>
                      {editable && (
                        <Button size="sm" variant={row.decision === "match" && row.student_id === c.student_id ? "primary" : "secondary"} disabled={busy || hasError} onClick={() => decide("match", c.student_id)}>
                          {row.decision === "match" && row.student_id === c.student_id ? "Eşleşti" : "Bu öğrenci"}
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {editable && (
              <>
                <div className="mt-3">
                  <Input placeholder="Başka bir öğrenci ara…" value={q} onChange={(e) => setQ(e.target.value)} />
                  {q.trim().length >= 2 && found.map((b) => (
                    <div key={b.id} className="mt-1 flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-surface-2">
                      <span>{b.full_name} <span className="text-xs text-muted">{[b.student_no, b.center, b.class].filter(Boolean).join(" · ")}</span></span>
                      <Button size="sm" variant="ghost" disabled={busy || hasError} onClick={() => decide("match", b.id)}>Eşleştir</Button>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant={row.decision === "new" ? "primary" : "secondary"} disabled={busy || hasError} onClick={() => decide("new")}>Yeni öğrenci oluştur</Button>
                  <Button size="sm" variant={row.decision === "later" ? "primary" : "secondary"} disabled={busy} onClick={() => decide("later")}>Sonra incele</Button>
                  <Button size="sm" variant={row.decision === "skip" ? "primary" : "secondary"} disabled={busy} onClick={() => decide("skip")}>Atla</Button>
                </div>
                <p className="mt-2 text-xs text-muted">"Sonra incele" ve "Atla" satırları sınava kaydedilmez. Benzer isimler hiçbir zaman otomatik birleştirilmez.</p>
              </>
            )}
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-sm font-medium">
              <span>PDF sayfası {row.page}</span>
              <a href={img} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-xs font-normal text-primary hover:underline">Büyük aç <ExternalLink className="size-3" /></a>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt={`PDF sayfa ${row.page}; satır vurgulu`} className="w-full rounded-md border border-border bg-white" loading="lazy" />
          </div>
        </div>
      </div>
    </Dialog>
  );
}
