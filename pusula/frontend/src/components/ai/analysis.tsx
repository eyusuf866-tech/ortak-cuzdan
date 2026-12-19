"use client";

import { AlertTriangle, CheckCircle2, Pencil, Sparkles } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/empty";
import { Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";

export type Analysis = {
  id: number; kind: string; kind_label: string; provider: string; model: string | null; status: string; created_at: string | null; approved_at: string | null;
  sections: { key: string; title: string; content: string }[]; data_sufficiency: string | null; note: string | null; edited: boolean; outdated: boolean; tokens: number;
};
export type AiUsage = { calls: number; limit: number; enabled: boolean; provider: string; model: string | null; configured: boolean };

export const PROVIDER_LABEL: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", rules: "Kural tabanlı (AI kapalı)" };

export function UsageNotice({ usage }: { usage: AiUsage | null }) {
  if (!usage) return null;
  if (!usage.configured || !usage.enabled)
    return (
      <Notice tone="warning">
        Sunucuda yapay zekâ sağlayıcısı {usage.configured ? "yönetici tarafından kapatılmış" : "yapılandırılmamış"}. Analizler hesaplanmış istatistiklerden kural tabanlı olarak üretilir; metinler daha kısa ve kalıplıdır.
      </Notice>
    );
  return (
    <Notice>
      Sağlayıcı: {PROVIDER_LABEL[usage.provider] ?? usage.provider} {usage.model ? `(${usage.model})` : ""} · Bu ay {usage.calls}/{usage.limit} çağrı. Yapay zekâya ad, soyad, telefon, öğrenci numarası, veli bilgisi ve PDF gönderilmez; yalnızca kimliksizleştirilmiş istatistikler gönderilir.
    </Notice>
  );
}

export function AnalysisCard({ a, onSaved }: { a: Analysis; onSaved: (a: Analysis) => void }) {
  const { can } = useSession();
  const [edit, setEdit] = React.useState(false);
  const [draft, setDraft] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const save = async (approve: boolean) => {
    setBusy(true);
    try {
      const r = await api<Analysis>(`/ai/analyses/${a.id}`, { method: "PUT", body: { sections: edit ? draft : {}, approve } });
      toast.success(approve ? "Analiz onaylandı." : "Değişiklikler kaydedildi.");
      setEdit(false);
      onSaved(r);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <span className="font-medium">{a.kind_label}</span>
            {a.status === "approved" ? <Badge tone="success"><CheckCircle2 /> Onaylandı</Badge> : <Badge tone="neutral">Taslak</Badge>}
            {a.edited && <Badge tone="outline">Düzenlendi</Badge>}
            {a.outdated && <Badge tone="warning"><AlertTriangle /> Güncel değil</Badge>}
          </div>
          <div className="mt-1 text-xs text-muted">
            {fmtDate(a.created_at)} · {PROVIDER_LABEL[a.provider] ?? a.provider}
            {a.model ? ` · ${a.model}` : ""}
            {a.tokens ? ` · ${a.tokens} belirteç` : ""}
          </div>
        </div>
        {can("ai.approve") && (
          <div className="flex gap-2">
            {edit ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => setEdit(false)}>Vazgeç</Button>
                <Button size="sm" variant="secondary" loading={busy} onClick={() => save(false)}>Kaydet</Button>
                <Button size="sm" loading={busy} onClick={() => save(true)}>Kaydet ve onayla</Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="ghost" onClick={() => { setDraft(Object.fromEntries(a.sections.map((s) => [s.key, s.content]))); setEdit(true); }}>
                  <Pencil className="size-4" /> Düzenle
                </Button>
                {a.status !== "approved" && <Button size="sm" variant="secondary" loading={busy} onClick={() => save(true)}>Onayla</Button>}
              </>
            )}
          </div>
        )}
      </div>
      <div className="space-y-4 px-5 py-4">
        {a.outdated && <Notice tone="warning">Bu analiz oluşturulduktan sonra yeni sınav sonucu eklendi. Güncel analiz için yeniden oluşturun.</Notice>}
        {a.data_sufficiency && <p className="text-xs text-muted">Veri yeterliliği: {a.data_sufficiency}</p>}
        {a.sections.map((s) => (
          <section key={s.key}>
            <h4 className="text-sm font-semibold">{s.title}</h4>
            {edit ? (
              <Textarea className="mt-1.5" rows={Math.min(10, Math.max(3, s.content.split("\n").length + 1))} value={draft[s.key] ?? ""} onChange={(e) => setDraft({ ...draft, [s.key]: e.target.value })} />
            ) : (
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-text/90">{s.content || "—"}</p>
            )}
          </section>
        ))}
        {a.note && <p className="text-xs text-muted">{a.note}</p>}
        <p className="border-t border-border pt-3 text-xs text-muted">Bu metin otomatik üretilmiştir ve öğretmen değerlendirmesinin yerini tutmaz. Psikolojik tanı içermez.</p>
      </div>
    </Card>
  );
}
