"use client";

import Link from "next/link";
import * as React from "react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty";
import { Delta } from "@/components/ui/stat";
import { fmt, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SeriesPoint, StudentResp, SubjectPoint } from "./types";

function tone(d: number | null, t = 0.5) {
  if (d === null) return "";
  if (d > t) return "bg-success-soft text-success";
  if (d < -t) return "bg-danger-soft text-danger";
  return "";
}

export function HistoryTab({ data }: { data: StudentResp }) {
  const [cell, setCell] = React.useState<{ exam: SeriesPoint; code: string; v: SubjectPoint; prev: SubjectPoint | null } | null>(null);
  const [a, setA] = React.useState<string>("");
  const [b, setB] = React.useState<string>("");
  if (!data.series.length) return <EmptyState title="Sınav sonucu yok" />;
  const codes: [string, string][] = [];
  data.series.forEach((s) => Object.entries(s.subjects).forEach(([c, v]) => !codes.some(([x]) => x === c) && codes.push([c, v.name])));
  const rows = [...data.series].reverse();
  const ea = data.series.find((s) => s.exam_id === a);
  const eb = data.series.find((s) => s.exam_id === b);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Sınav karşılaştırma tablosu</CardTitle>
            <CardDescription>Renkler bir önceki sınava göre değişimi gösterir (±0,5 net eşik). Ders hücresine tıklayarak doğru/yanlış/boş ayrıntısını görün.</CardDescription>
          </div>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>
                <th className="sticky left-0 bg-surface-2 px-3 py-2 text-left font-medium">Sınav</th>
                <th className="px-3 py-2 text-right font-medium">Net</th>
                <th className="px-3 py-2 text-right font-medium">Değişim</th>
                <th className="px-3 py-2 text-right font-medium">Puan</th>
                <th className="px-3 py-2 text-right font-medium">Sıra</th>
                <th className="px-3 py-2 text-right font-medium">Yüzdelik</th>
                <th className="px-3 py-2 text-right font-medium">z</th>
                <th className="px-3 py-2 text-right font-medium">Sınav ort.</th>
                {codes.map(([c, n]) => (
                  <th key={c} className="px-3 py-2 text-right font-medium">{n}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const idx = data.series.indexOf(s);
                const prev = idx > 0 ? data.series[idx - 1] : null;
                const d = prev && s.net !== null && prev.net !== null ? s.net - prev.net : null;
                return (
                  <tr key={s.exam_id} className="border-t border-border">
                    <td className="sticky left-0 bg-surface px-3 py-2">
                      <Link href={`/sinavlar/${s.exam_id}?ogrenci=${data.student.id}`} className="font-medium hover:text-primary">{s.exam_name}</Link>
                      <div className="text-xs text-muted">{fmtDate(s.exam_date)} · {s.exam_n} katılımcı</div>
                    </td>
                    <td className="num px-3 py-2 text-right font-semibold">{fmt(s.net)}</td>
                    <td className="px-3 py-2 text-right"><Delta value={d} /></td>
                    <td className="num px-3 py-2 text-right">{fmt(s.score)}</td>
                    <td className="num px-3 py-2 text-right">{s.rank ?? "—"}</td>
                    <td className="num px-3 py-2 text-right">{fmt(s.percentile, 1)}</td>
                    <td className="num px-3 py-2 text-right">{fmt(s.z, 2)}</td>
                    <td className="num px-3 py-2 text-right text-muted">{fmt(s.exam_mean)}</td>
                    {codes.map(([c]) => {
                      const v = s.subjects[c];
                      const pv = prev?.subjects[c] ?? null;
                      const dd = v?.net != null && pv?.net != null ? v.net - pv.net : null;
                      return (
                        <td key={c} className="px-1 py-1 text-right">
                          {v ? (
                            <button
                              onClick={() => setCell({ exam: s, code: c, v, prev: pv })}
                              className={cn("num w-full rounded px-2 py-1 text-right hover:ring-1 hover:ring-primary/40 cursor-pointer", tone(dd))}
                              title={dd !== null ? `Önceki sınava göre ${dd > 0 ? "+" : ""}${fmt(dd)}` : undefined}
                            >
                              {fmt(v.net)}
                            </button>
                          ) : (
                            <span className="px-2 text-muted">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {data.series.length >= 2 && (
        <Card>
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>İki sınavı karşılaştır</CardTitle>
              <CardDescription>Sınav zorluğu farklı olabilir; ham fark ile birlikte sınav ortalamasındaki değişime de bakın.</CardDescription>
            </div>
            <div className="flex gap-2">
              {[[a, setA], [b, setB]].map(([val, set], i) => (
                <select
                  key={i}
                  className="h-8 rounded-md border border-border bg-surface px-2 text-xs"
                  value={val as string}
                  onChange={(e) => (set as (v: string) => void)(e.target.value)}
                  aria-label={i === 0 ? "Birinci sınav" : "İkinci sınav"}
                >
                  <option value="">{i === 0 ? "Önceki sınav" : "Sonraki sınav"}</option>
                  {data.series.map((s) => <option key={s.exam_id} value={s.exam_id}>{s.exam_name} ({fmtDate(s.exam_date)})</option>)}
                </select>
              ))}
            </div>
          </CardHeader>
          {ea && eb ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Gösterge</th>
                    <th className="px-4 py-2 text-right font-medium">{ea.exam_name}</th>
                    <th className="px-4 py-2 text-right font-medium">{eb.exam_name}</th>
                    <th className="px-4 py-2 text-right font-medium">Değişim</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["Toplam net", ea.net, eb.net],
                    ["Puan", ea.score, eb.score],
                    ["Sınav ortalaması", ea.exam_mean, eb.exam_mean],
                    ["Ortalamadan fark", ea.diff_from_mean, eb.diff_from_mean],
                    ["z değeri", ea.z, eb.z],
                    ["Kurum içi yüzdelik", ea.percentile, eb.percentile],
                    ...codes.map(([c, n]) => [`${n} neti`, ea.subjects[c]?.net ?? null, eb.subjects[c]?.net ?? null]),
                  ].map(([label, x, y]) => (
                    <tr key={label as string} className="border-t border-border">
                      <td className="px-4 py-2">{label as string}</td>
                      <td className="num px-4 py-2 text-right">{fmt(x as number | null)}</td>
                      <td className="num px-4 py-2 text-right">{fmt(y as number | null)}</td>
                      <td className="px-4 py-2 text-right">
                        <Delta value={x !== null && y !== null ? (y as number) - (x as number) : null} digits={label === "z değeri" ? 2 : 2} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 py-6 text-center text-xs text-muted">Karşılaştırmak için iki sınav seçin.</p>
          )}
        </Card>
      )}

      <Dialog open={!!cell} onOpenChange={(v) => !v && setCell(null)} title={cell ? `${cell.v.name} · ${cell.exam.exam_name}` : ""} description={cell ? fmtDate(cell.exam.exam_date) : undefined} size="sm">
        {cell && (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[
              ["Soru sayısı", cell.v.q],
              ["Doğru", cell.v.correct],
              ["Yanlış", cell.v.wrong],
              ["Boş", cell.v.blank],
              ["Net", fmt(cell.v.net)],
              ["Başarı", cell.v.percent != null ? `%${fmt(cell.v.percent, 1)}` : "—"],
              ["Sınav ortalaması (net)", fmt(cell.v.exam_mean_net)],
              ["Önceki sınav neti", fmt(cell.prev?.net ?? null)],
            ].map(([k, v]) => (
              <div key={k as string} className="rounded-md bg-surface-2 px-3 py-2">
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="num mt-0.5 font-semibold">{v ?? "—"}</dd>
              </div>
            ))}
          </dl>
        )}
      </Dialog>
    </div>
  );
}
