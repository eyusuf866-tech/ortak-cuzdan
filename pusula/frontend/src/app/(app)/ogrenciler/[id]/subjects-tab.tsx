"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, Legend, SERIES, TrendChart } from "@/components/charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Delta } from "@/components/ui/stat";
import { Segmented } from "@/components/ui/tabs";
import { fmt, fmtDateShort } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RANGE_OPTS, sliceRange, type Range } from "./overview-tab";
import type { StudentResp } from "./types";

export function SubjectsTab({ data }: { data: StudentResp }) {
  const [range, setRange] = React.useState<Range>("all");
  const [unit, setUnit] = React.useState<"net" | "percent">("percent");
  const codes = React.useMemo(() => {
    const seen = new Map<string, string>();
    data.series.forEach((s) => Object.entries(s.subjects).forEach(([c, v]) => seen.set(c, v.name)));
    return [...seen.entries()];
  }, [data.series]);
  const [on, setOn] = React.useState<Record<string, boolean>>({});
  if (!data.series.length) return <EmptyState title="Gösterilecek sınav sonucu yok" />;
  const active = codes.filter(([c]) => on[c] !== false);
  const rows = sliceRange(data.series, range).map((s) => {
    const r: Record<string, unknown> = { label: fmtDateShort(s.exam_date), exam_id: s.exam_id };
    for (const [c] of codes) r[c] = s.subjects[c]?.[unit] ?? null;
    return r;
  });
  const last = data.series[data.series.length - 1];
  const bars = codes.map(([c, name]) => ({ name, Öğrenci: last.subjects[c]?.percent ?? null, "Sınav ort.": last.subjects[c]?.exam_mean_percent ?? null }));
  const colorOf = (c: string) => SERIES[codes.findIndex(([x]) => x === c) % SERIES.length];

  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <Card className="xl:col-span-3">
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Derslere göre gelişim</CardTitle>
            <CardDescription>Dersleri açıp kapatarak karşılaştırın.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Segmented value={unit} onChange={setUnit} options={[{ value: "percent", label: "Başarı %" }, { value: "net", label: "Net" }]} />
            <Segmented value={range} onChange={setRange} options={RANGE_OPTS} />
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-3 flex flex-wrap gap-2">
            {codes.map(([c, name]) => {
              const isOn = on[c] !== false;
              return (
                <button
                  key={c}
                  onClick={() => setOn((s) => ({ ...s, [c]: !isOn }))}
                  aria-pressed={isOn}
                  className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs cursor-pointer", isOn ? "border-border text-text" : "border-dashed border-border text-muted")}
                >
                  <span className="inline-block size-2 rounded-full" style={{ background: isOn ? colorOf(c) : "var(--border)" }} />
                  {name}
                </button>
              );
            })}
          </div>
          <TrendChart
            data={rows}
            xKey="label"
            height={300}
            hideLegend
            suffix={unit === "percent" ? "%" : ""}
            yDomain={unit === "percent" ? [0, 100] : [0, "auto"]}
            series={active.map(([c, name]) => ({ key: c, name, color: colorOf(c) }))}
          />
        </CardContent>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader>
          <div>
            <CardTitle>Son sınav: ders başarısı</CardTitle>
            <CardDescription>{last.exam_name} · sınav ortalamasıyla</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-2">
            <Legend series={[{ key: "a", name: "Öğrenci", color: SERIES[0] }, { key: "b", name: "Sınav ortalaması", color: SERIES[1] }]} />
          </div>
          <div style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} layout="vertical" margin={{ left: 8, right: 16 }} barCategoryGap="25%" barGap={2}>
                <CartesianGrid stroke="var(--chart-grid)" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} width={110} />
                <Tooltip content={<ChartTooltip suffix="%" />} cursor={{ fill: "var(--surface-2)" }} />
                <Bar dataKey="Öğrenci" fill={SERIES[0]} radius={[0, 4, 4, 0]} isAnimationActive={false} />
                <Bar dataKey="Sınav ort." fill={SERIES[1]} radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
      <Card className="xl:col-span-5">
        <CardHeader>
          <CardTitle>Ders özeti</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>
                <th className="px-4 py-2 text-left font-medium">Ders</th>
                <th className="px-4 py-2 text-right font-medium">Son D / Y / B</th>
                <th className="px-4 py-2 text-right font-medium">Son net</th>
                <th className="px-4 py-2 text-right font-medium">Son başarı</th>
                <th className="px-4 py-2 text-right font-medium">Sınav ort. %</th>
                <th className="px-4 py-2 text-right font-medium">Önceki sınava göre</th>
                <th className="px-4 py-2 text-right font-medium">Tüm sınav ort. %</th>
              </tr>
            </thead>
            <tbody>
              {codes.map(([c, name]) => {
                const v = last.subjects[c];
                const ch = data.metrics.subject_changes[c];
                return (
                  <tr key={c} className="border-t border-border">
                    <td className="px-4 py-2 font-medium">{name}</td>
                    <td className="num px-4 py-2 text-right text-muted">{v ? `${v.correct ?? "—"} / ${v.wrong ?? "—"} / ${v.blank ?? "—"}` : "—"}</td>
                    <td className="num px-4 py-2 text-right font-medium">{fmt(v?.net ?? null)}</td>
                    <td className="num px-4 py-2 text-right">{v?.percent != null ? `%${fmt(v.percent, 1)}` : "—"}</td>
                    <td className="num px-4 py-2 text-right text-muted">{v?.exam_mean_percent != null ? `%${fmt(v.exam_mean_percent, 1)}` : "—"}</td>
                    <td className="px-4 py-2 text-right"><Delta value={ch?.change ?? null} /></td>
                    <td className="num px-4 py-2 text-right">{data.metrics.subject_mean_percent[c]?.percent != null ? `%${fmt(data.metrics.subject_mean_percent[c].percent, 1)}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
