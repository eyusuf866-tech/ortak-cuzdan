"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { SERIES, TrendChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Segmented } from "@/components/ui/tabs";
import { fmt, fmtDateShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { StudentResp } from "./types";

export type Range = "3" | "5" | "10" | "all";
export const RANGE_OPTS: { value: Range; label: string }[] = [
  { value: "3", label: "Son 3" },
  { value: "5", label: "Son 5" },
  { value: "10", label: "Son 10" },
  { value: "all", label: "Tümü" },
];
export function sliceRange<T>(arr: T[], r: Range): T[] {
  return r === "all" ? arr : arr.slice(-Number(r));
}

const LINES = [
  { key: "net", name: "Öğrenci", color: SERIES[0] },
  { key: "exam_mean", name: "Sınav ortalaması", color: SERIES[1], dashed: true },
  { key: "class_mean", name: "Sınıf ortalaması", color: SERIES[2], dashed: true },
];

export function OverviewTab({ data }: { data: StudentResp }) {
  const router = useRouter();
  const [range, setRange] = React.useState<Range>("all");
  const [metric, setMetric] = React.useState<"net" | "score" | "z" | "percentile">("net");
  const [show, setShow] = React.useState<Record<string, boolean>>({ net: true, exam_mean: true, class_mean: true });
  if (!data.series.length) return <EmptyState title="Gösterilecek sınav sonucu yok" />;
  const rows = sliceRange(data.series, range).map((s) => ({ ...s, label: fmtDateShort(s.exam_date) }));
  const hasClass = rows.some((r) => r.class_mean !== null);
  const goal = data.metrics.goal.target_net;

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Gelişim grafiği</CardTitle>
            <CardDescription>Bir noktaya tıklayarak sınav detayına gidin. Girilmeyen sınavlar grafikte sıfır olarak gösterilmez.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Segmented
              value={metric}
              onChange={setMetric}
              options={[
                { value: "net", label: "Net" },
                { value: "score", label: "Puan" },
                { value: "z", label: "z" },
                { value: "percentile", label: "Yüzdelik" },
              ]}
            />
            <Segmented value={range} onChange={setRange} options={RANGE_OPTS} />
          </div>
        </CardHeader>
        <CardContent>
          {metric === "net" && (
            <div className="mb-3 flex flex-wrap gap-2">
              {LINES.filter((l) => l.key !== "class_mean" || hasClass).map((l) => (
                <button
                  key={l.key}
                  onClick={() => setShow((s) => ({ ...s, [l.key]: !s[l.key] }))}
                  aria-pressed={show[l.key]}
                  className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs cursor-pointer", show[l.key] ? "border-border bg-surface text-text" : "border-dashed border-border text-muted")}
                >
                  <span className="inline-block size-2 rounded-full" style={{ background: show[l.key] ? l.color : "var(--border)" }} />
                  {l.name}
                </button>
              ))}
            </div>
          )}
          <TrendChart
            data={rows}
            xKey="label"
            height={300}
            hideLegend={metric === "net"}
            digits={metric === "z" ? 2 : metric === "percentile" ? 1 : 2}
            series={
              metric === "net"
                ? LINES.filter((l) => show[l.key] && (l.key !== "class_mean" || hasClass))
                : [{ key: metric, name: { score: "Puan", z: "z değeri", percentile: "Kurum içi yüzdelik" }[metric], color: SERIES[0] }]
            }
            refLine={metric === "net" && goal !== null ? { y: goal, label: `Hedef ${fmt(goal)}` } : metric === "z" ? { y: 0, label: "Ortalama" } : undefined}
            onPointClick={(r) => router.push(`/sinavlar/${r.exam_id}?ogrenci=${data.student.id}`)}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Özet göstergeler</CardTitle>
        </CardHeader>
        <dl className="divide-y divide-border text-sm">
          {[
            ["İlk sınavdan bu yana", data.metrics.change_first_last, true],
            ["Son 3 sınav ortalaması", data.metrics.ma3, false],
            ["Son 5 sınav ortalaması", data.metrics.ma5, false],
            ["Eğilim (sınav başına net)", data.metrics.trend_slope, true],
            ["Sınav ortalamasından fark", data.metrics.diff_from_mean, true],
            ["Sınıf ortalamasından fark", data.metrics.diff_from_class, true],
            ["En düşük net", data.metrics.min_net, false],
            ["Standart sapma", data.metrics.std, false],
          ].map(([label, v, signed]) => (
            <div key={label as string} className="flex items-center justify-between px-5 py-2.5">
              <dt className="text-muted">{label as string}</dt>
              <dd className={cn("num font-medium", signed && typeof v === "number" && (v > 0 ? "text-success" : v < 0 ? "text-danger" : ""))}>
                {typeof v === "number" ? `${signed && v > 0 ? "+" : ""}${fmt(v)}` : "—"}
              </dd>
            </div>
          ))}
          <div className="px-5 py-2.5 text-xs text-muted">{data.metrics.participation.note || `Katılım: %${fmt(data.metrics.participation.rate, 1)} (${data.metrics.participation.attended}/${data.metrics.participation.expected})`}</div>
        </dl>
      </Card>
    </div>
  );
}
