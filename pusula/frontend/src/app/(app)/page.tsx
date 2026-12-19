"use client";

import { FileUp, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { BarsChart, SERIES, TrendChart } from "@/components/charts";
import { PageHeader } from "@/components/layout/app-shell";
import { AlertDot, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { PageSkeleton } from "@/components/ui/skeleton";
import { Delta, KpiCard } from "@/components/ui/stat";
import { Segmented } from "@/components/ui/tabs";
import { fmt, fmtDate, fmtDateShort } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

type Person = { student_id: string; full_name: string; net?: number; score?: number; change?: number; last_net?: number; level?: string; title?: string };
type Dash = {
  exam_type: { id: number; code: string; name: string; subjects: { code: string; name: string }[] };
  kpi: {
    active_students: number;
    exam_count: number;
    last_exam?: { id: string; name: string; date: string; center: string };
    last_participants?: number;
    mean_net?: number | null;
    mean_score?: number | null;
    mean_change?: number | null;
    common_change?: number | null;
    common_n?: number;
    participation_rate?: number | null;
    improving: number;
    declining: number;
    follow_up: number;
  };
  timeline: { exam_id: string; name: string; date: string; center: string; n: number; mean: number | null; median: number | null; score_mean: number | null; subjects: Record<string, number | null> }[];
  subjects_last: { code: string; name: string; percent: number | null; net: number | null }[];
  histogram: { label: string; count: number }[];
  bands: { label: string; count: number }[];
  center_comparison: { center: string; exams: number; last_mean: number | null; mean: number | null; participants: number }[];
  class_comparison: { class: string; mean: number | null; n: number }[];
  top10: Person[];
  improvers: Person[];
  decliners: Person[];
  guidance: Person[];
  recent_imports: { id: string; file_name: string; exam_id: string | null; exam_name: string; date: string; results: number | null; committed_at: string }[];
};

function PersonList({ rows, render, empty }: { rows: Person[]; render: (p: Person) => React.ReactNode; empty: string }) {
  if (!rows.length) return <p className="px-5 py-6 text-center text-xs text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-border">
      {rows.map((p, i) => (
        <li key={p.student_id}>
          <Link href={`/ogrenciler/${p.student_id}`} className="flex items-center justify-between gap-3 px-5 py-2 text-sm hover:bg-surface-2">
            <span className="flex min-w-0 items-center gap-2">
              <span className="num w-5 text-xs text-muted">{i + 1}</span>
              <span className="truncate">{p.full_name}</span>
            </span>
            <span className="shrink-0">{render(p)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const { filters, can } = useSession();
  const { data, error, loading, reload } = useApi<Dash>("/dashboard", {
    exam_type_id: filters.examTypeId,
    center_id: filters.centerId,
    academic_year_id: filters.yearId,
  });
  const [subjectMode, setSubjectMode] = React.useState<"last" | "trend">("last");

  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (loading && !data) return <PageSkeleton />;
  if (!data) return null;
  const k = data.kpi;
  const multiCenter = new Set(data.timeline.map((t) => t.center)).size > 1;
  const timeline = data.timeline.map((t) => ({ ...t, label: multiCenter ? `${fmtDateShort(t.date)} · ${t.center.split(" ")[0]}` : fmtDateShort(t.date) }));
  const subjects = data.exam_type.subjects;

  return (
    <div>
      <PageHeader
        title="Genel bakış"
        description={
          <>
            {data.exam_type.name} sınavları · {k.exam_count} sınav
            {k.last_exam && (
              <>
                {" "}
                · son sınav <Link className="text-primary hover:underline" href={`/sinavlar/${k.last_exam.id}`}>{k.last_exam.name}</Link> ({fmtDate(k.last_exam.date)})
              </>
            )}
          </>
        }
        actions={
          can("reports.create") && (
            <Button variant="secondary" size="sm" asChild>
              <Link href="/raporlar">Rapor oluştur</Link>
            </Button>
          )
        }
      />

      {k.exam_count === 0 ? (
        <Card>
          <EmptyState
            icon={FileUp}
            title={`Bu seçim için henüz ${data.exam_type.name} sınavı yok`}
            description="Panel, yüklenen sınav sonuçlarından hesaplanır. Örnek veya tahmini değer gösterilmez. Üst çubuktan yıl, merkez veya sınav türünü değiştirebilir ya da ilk sınavı yükleyebilirsiniz."
            action={
              can("imports.manage") && (
                <Button asChild>
                  <Link href="/yukle">Sınav yükle</Link>
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <KpiCard label="Aktif öğrenci" value={fmt(k.active_students, 0)} href="/ogrenciler" />
            <KpiCard label="Son sınav katılımı" value={fmt(k.last_participants ?? null, 0)} sub={k.participation_rate != null ? `Katılım %${fmt(k.participation_rate, 1)}` : "Beklenen liste yok"} href={k.last_exam ? `/sinavlar/${k.last_exam.id}` : undefined} hint="Katılım oranı yalnızca sınava girmesi beklenen öğrenci listesi tanımlıysa hesaplanır." />
            <KpiCard label="Ortalama net" value={fmt(k.mean_net ?? null)} sub={<Delta value={k.mean_change ?? null} />} hint="Son sınavın ortalaması ve bir önceki sınava göre ham fark." />
            <KpiCard label="Ortalama puan" value={fmt(k.mean_score ?? null)} />
            <KpiCard
              label="Ortak katılımcı değişimi"
              value={<Delta value={k.common_change ?? null} className="text-2xl" />}
              sub={k.common_n ? `${k.common_n} öğrenci` : "Yetersiz veri"}
              hint="Her iki sınava da giren öğrencilerin ortalama net değişimi. Katılımcı farkından etkilenmez."
            />
            <KpiCard label="Yükselen" value={<span className="text-success">{k.improving}</span>} href="/ogrenciler?trend=up" sub="öğrenci" />
            <KpiCard label="Düşen" value={<span className="text-danger">{k.declining}</span>} href="/ogrenciler?trend=down" sub="öğrenci" />
            <KpiCard label="Takip gereken" value={k.follow_up} href={can("alerts.manage") ? "/uyarilar" : undefined} sub="incelenmemiş uyarı" />
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle>Sınavlara göre ortalama net</CardTitle>
                  <CardDescription>
                    Bir noktaya tıklayarak sınav detayına gidebilirsiniz.
                    {multiCenter && " Birden fazla merkez seçili; merkez bazında incelemek için üst çubuktan merkez seçin."}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <TrendChart
                  data={timeline}
                  xKey="label"
                  series={[
                    { key: "mean", name: "Ortalama", color: SERIES[0] },
                    { key: "median", name: "Medyan", color: SERIES[1], dashed: true },
                  ]}
                  onPointClick={(r) => router.push(`/sinavlar/${r.exam_id}`)}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Başarı dağılımı</CardTitle>
                  <CardDescription>Son sınavda net aralıklarına göre öğrenci sayısı</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <BarsChart data={data.histogram} xKey="label" yKey="count" name="Öğrenci" digits={0} height={260} />
              </CardContent>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle>Ders başarı yüzdeleri</CardTitle>
                  <CardDescription>Ders başarı yüzdesi = ortalama net / soru sayısı</CardDescription>
                </div>
                <Segmented value={subjectMode} onChange={setSubjectMode} options={[{ value: "last", label: "Son sınav" }, { value: "trend", label: "Sınavlara göre" }]} />
              </CardHeader>
              <CardContent>
                {subjectMode === "last" ? (
                  <BarsChart data={data.subjects_last} xKey="name" yKey="percent" name="Başarı" suffix="%" max={100} height={260} />
                ) : (
                  <TrendChart
                    data={timeline.map((t) => ({ label: t.label, exam_id: t.exam_id, ...t.subjects }))}
                    xKey="label"
                    series={subjects.slice(0, 8).map((s, i) => ({ key: s.code, name: s.name, color: SERIES[i] }))}
                    suffix="%"
                    yDomain={[0, 100]}
                  />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Rehberlik takibi gereken öğrenciler</CardTitle>
                {can("alerts.manage") && (
                  <Link href="/uyarilar" className="text-xs text-primary hover:underline">
                    Tümü
                  </Link>
                )}
              </CardHeader>
              <PersonList
                rows={data.guidance}
                empty="İncelenmemiş kırmızı veya turuncu uyarı yok."
                render={(p) => (
                  <span className="flex items-center gap-2 text-xs text-muted">
                    <AlertDot level={p.level} />
                    <span className="max-w-40 truncate">{p.title}</span>
                  </span>
                )}
              />
            </Card>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Son sınavın ilk 10 öğrencisi</CardTitle>
              </CardHeader>
              <PersonList rows={data.top10} empty="Veri yok." render={(p) => <span className="num text-xs"><b>{fmt(p.net ?? null)}</b> net · {fmt(p.score ?? null)}</span>} />
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5"><TrendingUp className="size-4 text-success" /> En çok yükselenler</CardTitle>
              </CardHeader>
              <PersonList rows={data.improvers} empty="Karşılaştırma için en az iki sınav gerekir." render={(p) => <Delta value={p.change ?? null} />} />
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5"><TrendingDown className="size-4 text-danger" /> En çok düşenler</CardTitle>
              </CardHeader>
              <PersonList rows={data.decliners} empty="Düşüş gösteren öğrenci yok." render={(p) => <Delta value={p.change ?? null} />} />
            </Card>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-3">
            {data.center_comparison.length > 1 && (
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Merkez karşılaştırması</CardTitle>
                    <CardDescription>Her merkezin son sınav ortalaması</CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <BarsChart data={data.center_comparison} xKey="center" yKey="last_mean" name="Son ortalama" horizontal height={Math.max(160, data.center_comparison.length * 44)} />
                </CardContent>
              </Card>
            )}
            {data.class_comparison.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>Sınıf karşılaştırması (son sınav)</CardTitle>
                </CardHeader>
                <CardContent>
                  <BarsChart data={data.class_comparison} xKey="class" yKey="mean" name="Ortalama net" height={220} />
                </CardContent>
              </Card>
            )}
            <Card className={data.center_comparison.length > 1 || data.class_comparison.length ? "" : "xl:col-span-3"}>
              <CardHeader>
                <CardTitle>Son yüklenen sınavlar</CardTitle>
                {can("imports.manage") && (
                  <Link href="/aktarimlar" className="text-xs text-primary hover:underline">
                    Aktarım geçmişi
                  </Link>
                )}
              </CardHeader>
              {data.recent_imports.length === 0 ? (
                <p className="px-5 py-6 text-center text-xs text-muted">Henüz kaydedilmiş aktarım yok.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.recent_imports.map((r) => (
                    <li key={r.id}>
                      <Link href={r.exam_id ? `/sinavlar/${r.exam_id}` : `/aktarimlar`} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm hover:bg-surface-2">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{r.exam_name}</span>
                          <span className="block truncate text-xs text-muted">{r.file_name}</span>
                        </span>
                        <span className="shrink-0 text-right text-xs text-muted">
                          {fmtDate(r.date)}
                          {r.results != null && <Badge className="ml-2">{r.results} sonuç</Badge>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          <p className="mt-6 text-[11px] text-muted">
            Tüm değerler yüklenen sınav sonuçlarından hesaplanır; sınava girmeyen öğrenciler ortalamalara sıfır olarak katılmaz. Sınav türleri (LGS, TYT, AYT) birbirine karıştırılmaz.
          </p>
        </>
      )}
    </div>
  );
}
