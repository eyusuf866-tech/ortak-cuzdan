"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { fmtBytes, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import type { Batch } from "../yukle/types";

const STATUS: Record<string, { label: string; tone: "success" | "warning" | "neutral" | "danger" | "primary" }> = {
  parsed: { label: "Önizlemede", tone: "warning" },
  needs_mapping: { label: "Sütun eşleştirme bekliyor", tone: "warning" },
  committed: { label: "Kaydedildi", tone: "success" },
  rolled_back: { label: "Geri alındı", tone: "neutral" },
  discarded: { label: "İptal edildi", tone: "neutral" },
  failed: { label: "Başarısız", tone: "danger" },
};

export default function ImportsPage() {
  const { can, meta } = useSession();
  const q = useApi<Batch[]>(can("imports.manage") ? "/imports" : null);
  const [act, setAct] = React.useState<{ b: Batch; kind: "rollback" | "discard" } | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (!can("imports.manage")) return <EmptyState title="Aktarım geçmişini görme yetkiniz yok" />;
  const run = async () => {
    if (!act) return;
    setBusy(true);
    try {
      await api(`/imports/${act.b.id}/${act.kind}`, { method: "POST" });
      toast.success(act.kind === "rollback" ? "Aktarım geri alındı." : "Aktarım iptal edildi.");
      setAct(null);
      q.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "İşlem yapılamadı.");
    } finally {
      setBusy(false);
    }
  };
  const center = (id: unknown) => meta?.centers.find((c) => c.id === Number(id))?.name ?? "—";
  const et = (id: unknown) => meta?.exam_types.find((c) => c.id === Number(id))?.code ?? "";
  return (
    <div>
      <PageHeader title="Aktarım geçmişi" description="Yüklenen PDF dosyaları, durumları ve geri alma işlemleri." actions={<Button asChild><Link href="/yukle"><Upload className="size-4" /> Sınav yükle</Link></Button>} />
      {q.loading ? <Skeleton className="h-80" /> : q.error ? <ErrorState message={q.error.message} onRetry={q.reload} /> : !q.data?.length ? (
        <Card><EmptyState title="Henüz aktarım yok" /></Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  {["Yükleme", "Dosya", "Sınav", "Merkez", "Satır", "Durum", ""].map((h) => <th key={h} className="px-4 py-2 text-left font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {q.data.map((b) => {
                  const st = STATUS[b.status] ?? { label: b.status, tone: "neutral" as const };
                  const m = b.exam_meta;
                  return (
                    <tr key={b.id} className="border-t border-border">
                      <td className="whitespace-nowrap px-4 py-2.5">{fmtDate(b.created_at)}</td>
                      <td className="px-4 py-2.5"><div className="max-w-56 truncate font-medium" title={b.file_name}>{b.file_name}</div><div className="text-xs text-muted">{fmtBytes(b.file_size)}{b.page_count ? ` · ${b.page_count} sayfa` : ""}</div></td>
                      <td className="px-4 py-2.5">{b.exam_id ? <Link className="hover:text-primary" href={`/sinavlar/${b.exam_id}`}>{String(m.exam_name ?? "—")}</Link> : String(m.exam_name ?? "—")}<div className="text-xs text-muted">{et(m.exam_type_id)} · {fmtDate(m.exam_date as string)}</div></td>
                      <td className="px-4 py-2.5">{center(m.center_id)}</td>
                      <td className="num px-4 py-2.5">{b.summary?.total ?? "—"}{b.summary?.committed_results !== undefined && <span className="text-xs text-muted"> / {b.summary.committed_results} kayıt</span>}</td>
                      <td className="px-4 py-2.5"><Badge tone={st.tone}>{st.label}</Badge>{b.rolled_back_at && <div className="text-xs text-muted">{fmtDate(b.rolled_back_at)}</div>}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {(b.status === "parsed" || b.status === "needs_mapping" || b.status === "committed") && <Button size="sm" variant="ghost" asChild><Link href={`/yukle?aktarim=${b.id}`}>{b.status === "committed" ? "Aç" : "Devam et"}</Link></Button>}
                        {b.status === "committed" && <Button size="sm" variant="ghost" className="text-danger" onClick={() => setAct({ b, kind: "rollback" })}>Geri al</Button>}
                        {(b.status === "parsed" || b.status === "needs_mapping") && <Button size="sm" variant="ghost" className="text-danger" onClick={() => setAct({ b, kind: "discard" })}>İptal et</Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <ConfirmDialog
        open={!!act}
        onOpenChange={(v) => !v && setAct(null)}
        title={act?.kind === "rollback" ? "Aktarım geri alınsın mı?" : "Aktarım iptal edilsin mi?"}
        description={act?.kind === "rollback" ? "Bu aktarımla oluşturulan sınav, sonuçlar ve yeni öğrenci kayıtları silinir. Diğer sınavlar etkilenmez." : "Önizlemedeki satırlar ve düzeltmeler silinir."}
        danger
        loading={busy}
        confirmText={act?.kind === "rollback" ? "Geri al" : "İptal et"}
        onConfirm={run}
      />
    </div>
  );
}
