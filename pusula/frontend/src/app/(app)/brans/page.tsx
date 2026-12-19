"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { BarsChart, SERIES, TrendChart } from "@/components/charts";
import { PageHeader } from "@/components/layout/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Delta } from "@/components/ui/stat";
import { fmt, fmtDateShort } from "@/lib/format";
import { useExamType, useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

type Item = { student_id: string; full_name: string; last_net: number | null; last_percent: number | null; change: number | null; blank: number | null; exams: number };
type Resp = {
  subject_code: string; subject_name: string; students: number;
  timeline: { exam_id: string; exam_name: string; date: string; n: number; net: number | null; percent: number | null; blank: number | null }[];
  class_means_last: Record<string, number>;
  improvers: Item[]; decliners: Item[]; high_blank: Item[]; support: Item[];
};

export default function BranchPage() {
  const { can, me, filters } = useSession();
  const et = useExamType();
  const router = useRouter();
  const allowed = me?.role === "branch" ? new Set(me.assignments.map((a) => a.subject_code).filter(Boolean)) : null;
  const subjects = (et?.subjects ?? []).filter((s) => !allowed || allowed.has(s.code));
  const [code, setCode] = React.useState("");
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (subjects.length && !subjects.some((s) => s.code === code)) setCode(subjects[0].code);
  }, [subjects, code]);
  const q = useApi<Resp>(can("branch.view") && code ? "/branch" : null, { subject_code: code, exam_type_id: filters.examTypeId, center_id: filters.centerId, academic_year_id: filters.yearId });
  if (!can("branch.view")) return <EmptyState title="Branş analizini görme yetkiniz yok" />;
  if (!subjects.length) return <EmptyState title="Bu sınav türünde size atanmış ders yok" />;
  const d = q.data;
  const tl = (d?.timeline ?? []).map((t) => ({ ...t, label: fmtDateShort(t.date) }));
  const classes = Object.entries(d?.class_means_last ?? {}).map(([label, v]) => ({ label, v })).sort((a, b) => a.label.localeCompare(b.label, "tr"));
  return (
    <div>
      <PageHeader
        title="Branş analizi"
        description="Bir dersin zaman içindeki başarısı, sınıf karşılaştırması ve destek gereken öğrenciler."
        actions={
          <Select className="w-56" value={code} onChange={(e) => setCode(e.target.value)} aria-label="Ders">
            {subjects.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </Select>
        }
      />
      {q.loading ? <Skeleton className="h-96" /> : q.error ? <ErrorState message={q.error.message} onRetry={q.reload} /> : !d || !d.timeline.length ? (
        <Card><EmptyState title="Bu ders için sınav sonucu yok" description="Üst çubuktaki yıl, merkez veya sınav türü filtrelerini kontrol edin." /></Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader><div><CardTitle>{d.subject_name}: başarı yüzdesi</CardTitle><CardDescription>{d.students} öğrenci, {d.timeline.length} sınav. Noktaya tıklayarak sınava gidin.</CardDescription></div></CardHeader>
            <CardContent>
              <TrendChart data={tl} xKey="label" suffix="%" yDomain={[0, 100]} series={[{ key: "percent", name: "Başarı %", color: SERIES[0] }]} onPointClick={(r) => router.push(`/sinavlar/${r.exam_id}`)} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader><div><CardTitle>Son sınavda sınıflar</CardTitle><CardDescription>{d.timeline[d.timeline.length - 1].exam_name} · başarı yüzdesi</CardDescription></div></CardHeader>
            <CardContent>
              {classes.length ? <BarsChart data={classes} xKey="label" yKey="v" name="Başarı" suffix="%" max={100} height={260} /> : <p className="py-10 text-center text-sm text-muted">Sınıf bilgisi yok.</p>}
            </CardContent>
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader><CardTitle>Sınav bazında ortalamalar</CardTitle></CardHeader>
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted"><tr>{["Sınav", "Katılımcı", "Ort. net", "Başarı %", "Ort. boş"].map((h, i) => <th key={h} className={`px-4 py-2 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
              <tbody>{[...d.timeline].reverse().map((t) => (
                <tr key={t.exam_id} className="border-t border-border">
                  <td className="px-4 py-2"><Link className="hover:text-primary" href={`/sinavlar/${t.exam_id}`}>{t.exam_name}</Link> <span className="text-xs text-muted">{fmtDateShort(t.date)}</span></td>
                  <td className="num px-4 py-2 text-right">{t.n}</td><td className="num px-4 py-2 text-right">{fmt(t.net)}</td><td className="num px-4 py-2 text-right">%{fmt(t.percent, 1)}</td><td className="num px-4 py-2 text-right">{fmt(t.blank)}</td>
                </tr>))}</tbody>
            </table>
          </Card>
          <List title="En çok yükselenler" items={d.improvers} kind="change" />
          <List title="En çok düşenler" items={d.decliners} kind="change" />
          <List title="Destek gereken öğrenciler" desc="Son sınavda başarı %30'un altında" items={d.support} kind="percent" />
          <List title="Çok boş bırakanlar" desc="Son sınavda soruların en az %35'ini boş bırakan" items={d.high_blank} kind="blank" />
        </div>
      )}
    </div>
  );
}

function List({ title, desc, items, kind }: { title: string; desc?: string; items: Item[]; kind: "change" | "percent" | "blank" }) {
  return (
    <Card>
      <CardHeader><div><CardTitle>{title}</CardTitle>{desc && <CardDescription>{desc}</CardDescription>}</div></CardHeader>
      {!items.length ? <p className="px-5 pb-5 text-sm text-muted">Bu listede öğrenci yok.</p> : (
        <ul className="divide-y divide-border">
          {items.map((i) => (
            <li key={i.student_id} className="flex items-center justify-between px-5 py-2 text-sm">
              <Link className="hover:text-primary" href={`/ogrenciler/${i.student_id}?tab=dersler`}>{i.full_name}</Link>
              <span className="flex items-center gap-3">
                <span className="num text-xs text-muted">{fmt(i.last_net)} net</span>
                {kind === "change" ? <Delta value={i.change} /> : kind === "percent" ? <span className="num">%{fmt(i.last_percent, 1)}</span> : <span className="num">{i.blank} boş</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
