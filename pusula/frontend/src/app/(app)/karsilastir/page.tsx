"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartTooltip, Legend, SERIES } from "@/components/charts";
import { PageHeader } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState, Notice } from "@/components/ui/empty";
import { Field, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Delta } from "@/components/ui/stat";
import { fmt, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import type { ExamRow } from "../sinavlar/page";

type Cmp = { a: ExamRow; b: ExamRow; subjects: { code: string; name: string; a: number | null; b: number | null }[]; common: { n: number; mean_a: number | null; mean_b: number | null } };

export default function ComparePage() {
  const { filters } = useSession();
  const exams = useApi<ExamRow[]>("/exams", { exam_type_id: filters.examTypeId, center_id: filters.centerId, academic_year_id: filters.yearId });
  const [a, setA] = React.useState("");
  const [b, setB] = React.useState("");
  React.useEffect(() => {
    if (exams.data && exams.data.length >= 2 && !a && !b) {
      // Varsayılan: en son sınav ve aynı merkezdeki bir önceki sınav
      const last = exams.data[0];
      const prev = exams.data.find((e) => e.id !== last.id && e.center_id === last.center_id) ?? exams.data[1];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- liste yüklendiğinde bir kez varsayılan seçim
      setA(prev.id);
      setB(last.id);
    }
  }, [exams.data, a, b]);
  const cmp = useApi<Cmp>(a && b && a !== b ? "/exams/compare/two" : null, { a, b });

  if (exams.loading) return <Skeleton className="h-96" />;
  if (exams.error) return <ErrorState message={exams.error.message} onRetry={exams.reload} />;
  const list = exams.data ?? [];
  return (
    <div>
      <PageHeader title="Sınav karşılaştırma" description="Aynı türdeki iki sınavı karşılaştırın. Sınavlar farklı zorlukta olabileceği için ortak katılımcılar ayrıca gösterilir." />
      {list.length < 2 ? (
        <Card><EmptyState title="Karşılaştırma için en az iki sınav gerekir" description="Üst çubuktaki filtrelerle başka bir yıl, merkez veya sınav türü seçebilirsiniz." /></Card>
      ) : (
        <div className="space-y-4">
          <Card className="grid gap-4 p-4 sm:grid-cols-2">
            {[["Önceki sınav", a, setA], ["Sonraki sınav", b, setB]].map(([label, v, set]) => (
              <Field key={label as string} label={label as string}>
                <Select value={v as string} onChange={(e) => (set as (x: string) => void)(e.target.value)}>
                  {list.map((e) => <option key={e.id} value={e.id}>{e.name} · {fmtDate(e.exam_date)} · {e.center}</option>)}
                </Select>
              </Field>
            ))}
          </Card>
          {a === b ? <Notice tone="warning">İki farklı sınav seçin.</Notice> : cmp.loading ? <Skeleton className="h-80" /> : cmp.error ? <ErrorState message={cmp.error.message} /> : cmp.data && <Result c={cmp.data} />}
        </div>
      )}
    </div>
  );
}

function Result({ c }: { c: Cmp }) {
  const rows: [string, number | null | undefined, number | null | undefined][] = [
    ["Katılımcı", c.a.n, c.b.n],
    ["Ortalama net (tüm katılımcılar)", c.a.mean, c.b.mean],
    ["Ortalama puan", c.a.score_mean, c.b.score_mean],
    [`Ortak katılımcı ortalaması (${c.common.n} öğrenci)`, c.common.mean_a, c.common.mean_b],
  ];
  const bars = c.subjects.map((s) => ({ name: s.name, [c.a.name]: s.a, [c.b.name]: s.b }));
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Genel göstergeler</CardTitle></CardHeader>
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-xs text-muted">
            <tr><th className="px-4 py-2 text-left font-medium">Gösterge</th><th className="px-4 py-2 text-right font-medium">{c.a.name}</th><th className="px-4 py-2 text-right font-medium">{c.b.name}</th><th className="px-4 py-2 text-right font-medium">Değişim</th></tr>
          </thead>
          <tbody>
            {rows.map(([l, x, y]) => (
              <tr key={l} className="border-t border-border">
                <td className="px-4 py-2">{l}</td>
                <td className="num px-4 py-2 text-right">{fmt(x ?? null, l === "Katılımcı" ? 0 : 2)}</td>
                <td className="num px-4 py-2 text-right">{fmt(y ?? null, l === "Katılımcı" ? 0 : 2)}</td>
                <td className="px-4 py-2 text-right"><Delta value={x != null && y != null ? y - x : null} digits={l === "Katılımcı" ? 0 : 2} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-border px-4 py-3 text-xs text-muted">
          {c.common.n < 5 ? "Ortak katılımcı sayısı az olduğundan değişim yorumlanmamalıdır." : "Ortak katılımcı karşılaştırması, katılımcı değişiminden kaynaklanan farkı ayıklar. Sınavların zorluk farkı yine de değişime yansır."}
        </p>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>Ders başarı yüzdeleri</CardTitle><CardDescription>Tüm katılımcıların ortalaması</CardDescription></div></CardHeader>
        <CardContent>
          <Legend series={[{ key: "a", name: c.a.name, color: SERIES[0] }, { key: "b", name: c.b.name, color: SERIES[1] }]} />
          <div className="mt-2" style={{ height: 340 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} layout="vertical" margin={{ left: 8, right: 16 }} barGap={2} barCategoryGap="22%">
                <CartesianGrid stroke="var(--chart-grid)" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} width={120} />
                <Tooltip content={<ChartTooltip suffix="%" />} cursor={{ fill: "var(--surface-2)" }} />
                <Bar dataKey={c.a.name} fill={SERIES[0]} radius={[0, 4, 4, 0]} isAnimationActive={false} />
                <Bar dataKey={c.b.name} fill={SERIES[1]} radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
