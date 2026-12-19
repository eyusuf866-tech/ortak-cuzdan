"use client";

import { RefreshCw, Sparkles } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { AnalysisCard, UsageNotice, type Analysis, type AiUsage } from "@/components/ai/analysis";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import type { StudentResp } from "./types";

const KINDS = [
  { value: "detailed", label: "Detaylı akademik analiz" },
  { value: "short", label: "Kısa analiz" },
  { value: "parent_summary", label: "Veli görüşme özeti" },
  { value: "study_plan", label: "Öğrenciye özel çalışma önerisi" },
  { value: "advisor", label: "Danışman öğretmen değerlendirmesi" },
];

export function AiTab({ data }: { data: StudentResp }) {
  const { can } = useSession();
  const list = useApi<Analysis[]>(`/ai/students/${data.student.id}`, { exam_type_id: data.exam_type.id });
  const usage = useApi<AiUsage>(can("ai.use") ? "/ai/usage" : null);
  const [kind, setKind] = React.useState("detailed");
  const [busy, setBusy] = React.useState(false);

  const run = async (force: boolean) => {
    setBusy(true);
    try {
      const a = await api<Analysis>(`/ai/students/${data.student.id}`, { method: "POST", body: { kind, exam_type_id: data.exam_type.id, force } });
      list.setData((prev) => [a, ...(prev || []).filter((x) => x.id !== a.id)]);
      usage.reload();
      toast.success("Analiz hazır.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Analiz oluşturulamadı.");
    } finally {
      setBusy(false);
    }
  };
  const latestOfKind = list.data?.find((a) => a.kind === kind);

  return (
    <div className="space-y-4">
      {can("ai.use") && (
        <div className="flex flex-wrap items-center gap-2">
          <Select className="w-auto" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Analiz türü">
            {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </Select>
          <Button loading={busy} onClick={() => run(false)} disabled={!data.series.length}>
            <Sparkles className="size-4" /> {latestOfKind && !latestOfKind.outdated ? "Kayıtlı analizi getir" : "Analiz oluştur"}
          </Button>
          {latestOfKind && (
            <Button variant="secondary" loading={busy} onClick={() => run(true)}>
              <RefreshCw className="size-4" /> Yeniden oluştur
            </Button>
          )}
        </div>
      )}
      {can("ai.use") && <UsageNotice usage={usage.data} />}
      {list.loading ? (
        <Skeleton className="h-48" />
      ) : list.error ? (
        <ErrorState message={list.error.message} onRetry={list.reload} />
      ) : !list.data?.length ? (
        <EmptyState icon={Sparkles} title="Bu öğrenci için kayıtlı analiz yok" description={data.series.length ? "Analiz türünü seçip oluşturun. Aynı veriyle tekrar istendiğinde önbellekteki sonuç kullanılır." : "Analiz için en az bir sınav sonucu gerekir."} />
      ) : (
        list.data.map((a) => <AnalysisCard key={a.id} a={a} onSaved={(n) => list.setData((prev) => (prev || []).map((x) => (x.id === n.id ? { ...n, outdated: x.outdated } : x)))} />)
      )}
    </div>
  );
}
