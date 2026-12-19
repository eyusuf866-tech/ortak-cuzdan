"use client";

import { CheckCircle2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { ALERT_TONE, AlertDot, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, Notice } from "@/components/ui/empty";
import { Field, Input, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { AlertItem, StudentResp } from "./types";

export function AlertsTab({ data, onChanged }: { data: StudentResp; onChanged: () => void }) {
  const { can } = useSession();
  const [sel, setSel] = React.useState<AlertItem | null>(null);
  const [note, setNote] = React.useState("");
  const [follow, setFollow] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const open = (a: AlertItem) => {
    setSel(a);
    setNote(a.review_note || "");
    setFollow(a.follow_up_date || "");
  };
  const save = async () => {
    if (!sel) return;
    setBusy(true);
    try {
      await api(`/alerts/${sel.id}`, { method: "PUT", body: { reviewed: true, review_note: note || null, follow_up_date: follow || null } });
      toast.success("Uyarı incelendi olarak işaretlendi.");
      setSel(null);
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  if (!data.alerts.length) return <EmptyState icon={CheckCircle2} title="Aktif uyarı yok" description="Kurallar her sınav yüklemesinden sonra yeniden çalıştırılır." />;
  return (
    <div className="space-y-3">
      <Notice>Uyarılar akademik verilerden kurallarla üretilir; psikolojik bir değerlendirme veya tanı değildir. Eşikler Ayarlar sayfasından değiştirilebilir.</Notice>
      {data.alerts.map((a) => (
        <Card key={a.id} className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <AlertDot level={a.level} />
                <span className="font-medium">{a.title}</span>
                <Badge tone={ALERT_TONE[a.level]}>{a.level_label}</Badge>
                {a.reviewed && <Badge tone="neutral">İncelendi</Badge>}
              </div>
              <p className="mt-1.5 text-sm text-muted">{a.reason}</p>
              {a.suggested_action && <p className="mt-1.5 text-sm"><span className="text-muted">Önerilen eylem: </span>{a.suggested_action}</p>}
              <div className="mt-2 flex flex-wrap gap-x-4 text-xs text-muted">
                <span>Oluşturma: {fmtDate(a.created_at)}</span>
                {a.follow_up_date && <span>Takip: {fmtDate(a.follow_up_date)}</span>}
                {a.review_note && <span>Not: {a.review_note}</span>}
              </div>
            </div>
            {can("alerts.manage") && (
              <Button size="sm" variant="secondary" onClick={() => open(a)}>
                {a.reviewed ? "Notu düzenle" : "İncele"}
              </Button>
            )}
          </div>
        </Card>
      ))}
      <Dialog
        open={!!sel}
        onOpenChange={(v) => !v && setSel(null)}
        title="Uyarıyı incele"
        description={sel?.title}
        footer={
          <>
            <Button variant="secondary" onClick={() => setSel(null)}>Vazgeç</Button>
            <Button loading={busy} onClick={save}>İncelendi olarak kaydet</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="İnceleme notu">
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. Veliyle görüşme planlandı." />
          </Field>
          <Field label="Takip tarihi" hint="İsteğe bağlı">
            <Input type="date" value={follow} onChange={(e) => setFollow(e.target.value)} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
