"use client";

import { DatabaseBackup, Download, RotateCcw } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ErrorState, Notice } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, downloadUrl } from "@/lib/api";
import { fmtBytes, fmtDate } from "@/lib/format";
import { useApi } from "@/lib/use-api";

type B = { available: boolean; backups: { name: string; size: number; created_at: string }[] };

export function BackupTab() {
  const q = useApi<B>("/admin/backups");
  const [busy, setBusy] = React.useState(false);
  const [restore, setRestore] = React.useState<string | null>(null);
  const [typed, setTyped] = React.useState("");
  if (q.loading) return <Skeleton className="h-64" />;
  if (q.error || !q.data) return <ErrorState message={q.error?.message ?? ""} onRetry={q.reload} />;
  const make = async () => {
    setBusy(true);
    try {
      const r = await api<{ name: string; size: number }>("/admin/backups", { method: "POST" });
      toast.success(`Yedek alındı: ${r.name} (${fmtBytes(r.size)})`);
      q.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Yedek alınamadı.");
    } finally {
      setBusy(false);
    }
  };
  const doRestore = async () => {
    setBusy(true);
    try {
      await api(`/admin/backups/${encodeURIComponent(restore!)}/restore`, { method: "POST" });
      toast.success("Veritabanı geri yüklendi. Sayfa yenileniyor…");
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Geri yükleme başarısız.");
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <div><CardTitle>Veritabanı yedekleri</CardTitle><CardDescription>Yedekler sunucuda PostgreSQL özel biçiminde (pg_dump) saklanır. Yüklenen PDF dosyaları yedeğe dahil değildir; depolama klasörünü ayrıca yedekleyin.</CardDescription></div>
        <Button size="sm" loading={busy && !restore} disabled={!q.data.available} onClick={make}><DatabaseBackup className="size-4" /> Şimdi yedek al</Button>
      </CardHeader>
      {!q.data.available && <div className="px-5 pb-4"><Notice tone="warning">Sunucuda pg_dump bulunamadığı için yedek alınamıyor. Docker kurulumunda bu araç hazır gelir.</Notice></div>}
      {!q.data.backups.length ? <p className="px-5 pb-5 text-sm text-muted">Henüz yedek yok.</p> : (
        <ul className="divide-y divide-border">
          {q.data.backups.map((b) => (
            <li key={b.name} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
              <div><div className="num">{b.name}</div><div className="text-xs text-muted">{fmtDate(b.created_at, true)} · {fmtBytes(b.size)}</div></div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => downloadUrl(`/admin/backups/${encodeURIComponent(b.name)}`)}><Download className="size-4" /> İndir</Button>
                <Button size="sm" variant="secondary" onClick={() => { setRestore(b.name); setTyped(""); }}><RotateCcw className="size-4" /> Geri yükle</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog open={!!restore} onOpenChange={(o) => !o && setRestore(null)} danger loading={busy} confirmText="Geri yükle" title="Yedek geri yüklensin mi?"
        description={<div className="space-y-2"><p>Mevcut tüm veriler <b>{restore}</b> yedeğindeki hâliyle değiştirilir. Yedekten sonra yapılan aktarımlar, notlar ve görüşmeler kaybolur. Önce yeni bir yedek almanız önerilir.</p><p>Onaylamak için <b>GERİ YÜKLE</b> yazın:</p><Input value={typed} onChange={(e) => setTyped(e.target.value)} /></div>}
        onConfirm={() => (typed.trim().toLocaleUpperCase("tr") === "GERİ YÜKLE" ? doRestore() : toast.error("Onay metni eşleşmedi."))} />
    </Card>
  );
}
