"use client";

import * as React from "react";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { columnHelper, DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/empty";
import { Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

type A = { id: number; user: string | null; action: string; entity: string; entity_id: string | null; before: unknown; after: unknown; ip: string | null; created_at: string | null };
const ACTION: Record<string, string> = {
  create: "Oluşturma", update: "Güncelleme", delete: "Silme", restore: "Geri alma", login: "Giriş", login_failed: "Başarısız giriş", logout: "Çıkış",
  password_change: "Parola değişikliği", import_upload: "PDF yükleme", import_commit: "Aktarım onayı", import_rollback: "Aktarım geri alma", import_discard: "Aktarım iptali",
  merge: "Birleştirme", split: "Ayırma", purge: "Kalıcı silme", backup: "Yedek alma", restore_backup: "Yedek geri yükleme", retention: "Saklama temizliği",
  export: "Dışa aktarma", ai_analysis: "AI analizi", edit: "Düzenleme", review: "İnceleme", run: "Kural çalıştırma", upload: "PDF yükleme",
  commit: "Aktarım onayı", rollback: "Aktarım geri alma", discard: "Aktarım iptali", import_excel: "Excel ile aktarım", phone: "Telefon görüntüleme",
};
const ENTITY: Record<string, string> = {
  student: "Öğrenci", exam: "Sınav", import_batch: "Aktarım", user: "Kullanıcı", center: "Merkez", academic_year: "Eğitim yılı", group: "Grup", class: "Sınıf",
  subject: "Ders", setting: "Ayar", alert: "Uyarı", note: "Not", meeting: "Görüşme", goal: "Hedef", report: "Rapor", database: "Veritabanı", system: "Sistem",
  meeting_period: "Görüşme dönemi", enrollment: "Kayıt", ai_analysis: "AI analizi", students: "Öğrenciler", guidance_note: "Rehberlik notu",
  student_alias: "Öğrenci takma adı", parent_phone: "Veli telefonu", alerts: "Uyarılar",
};
const ch = columnHelper<A>();

export function AuditTab() {
  const { me } = useSession();
  const [entity, setEntity] = React.useState("");
  const q = useApi<A[]>("/admin/audit", { entity: entity || undefined, limit: 500 });
  const [open, setOpen] = React.useState<A | null>(null);
  const cols = React.useMemo(() => [
    ch.accessor("created_at", { header: "Zaman", meta: { label: "Zaman" }, cell: (c) => <span className="num whitespace-nowrap">{fmtDate(c.getValue(), true)}</span> }),
    ch.accessor("user", { header: "Kullanıcı", meta: { label: "Kullanıcı" }, cell: (c) => c.getValue() ?? "—" }),
    ch.accessor((a) => ACTION[a.action] ?? a.action, { id: "action", header: "İşlem", meta: { label: "İşlem" } }),
    ch.accessor((a) => ENTITY[a.entity] ?? a.entity, { id: "entity", header: "Kayıt türü", meta: { label: "Kayıt türü" } }),
    ch.accessor("entity_id", { header: "Kayıt", meta: { label: "Kayıt" }, cell: (c) => <span className="num text-xs text-muted">{c.getValue()?.slice(0, 12) ?? "—"}</span> }),
    ch.display({ id: "d", header: "", cell: (c) => (c.row.original.before || c.row.original.after) ? <button className="text-xs text-primary hover:underline" onClick={() => setOpen(c.row.original)}>Ayrıntı</button> : null }),
  ], []);
  const entities = [...new Set((q.data ?? []).map((a) => a.entity))];
  return (
    <Card>
      <CardHeader>
        <div><CardTitle>İşlem geçmişi</CardTitle><CardDescription>{me.scope === "all" ? "Tüm kullanıcıların işlemleri (son 500)" : "Yalnızca kendi işlemleriniz"}. Parolalar ve API anahtarları kayda geçirilmez.</CardDescription></div>
        <Select className="w-48" aria-label="Kayıt türü" value={entity} onChange={(e) => setEntity(e.target.value)}>
          <option value="">Tüm kayıt türleri</option>
          {[...new Set([...Object.keys(ENTITY), ...entities])].map((e) => <option key={e} value={e}>{ENTITY[e] ?? e}</option>)}
        </Select>
      </CardHeader>
      {q.loading ? <Skeleton className="m-5 h-64" /> : q.error ? <ErrorState message={q.error.message} onRetry={q.reload} /> : <DataTable data={q.data ?? []} columns={cols} />}
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)} size="lg" title={`${ACTION[open.action] ?? open.action} · ${ENTITY[open.entity] ?? open.entity}`} description={`${fmtDate(open.created_at, true)} · ${open.user ?? ""}${open.ip ? ` · ${open.ip}` : ""}`}>
          <div className="grid gap-3 md:grid-cols-2">
            {(["before", "after"] as const).map((k) => (
              <div key={k}><div className="mb-1 text-xs font-medium text-muted">{k === "before" ? "Önce" : "Sonra"}</div>
                <pre className="max-h-96 overflow-auto rounded-md bg-surface-2 p-3 text-xs">{open[k] ? JSON.stringify(open[k], null, 2) : "—"}</pre></div>
            ))}
          </div>
        </Dialog>
      )}
    </Card>
  );
}
