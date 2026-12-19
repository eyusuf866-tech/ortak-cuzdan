"use client";

import { ImageUp, Trash2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ErrorState, Notice } from "@/components/ui/empty";
import { Field, Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, ApiError, buildUrl, uploadWithProgress } from "@/lib/api";
import { useApi } from "@/lib/use-api";

type Settings = {
  institution: { name: string; subtitle: string; logo_path: string | null };
  alert_thresholds: Record<string, number>;
  ai: { monthly_call_limit: number; enabled: boolean; max_output_tokens: number };
  retention: { import_files_days: number; audit_days: number; deleted_students_days: number };
  server: { ai_provider: string; anthropic_configured: boolean; openai_configured: boolean; anthropic_model: string; openai_model: string; backup_available: boolean };
};

const TH: { key: string; label: string; hint: string; group: string }[] = [
  { key: "consecutive_decline_exams", label: "Art arda düşüş (sınav)", hint: "Toplam net bu kadar sınav üst üste düşerse", group: "Düşüş" },
  { key: "significant_drop_net", label: "Belirgin düşüş (net)", hint: "Bir önceki sınava göre net kaybı", group: "Düşüş" },
  { key: "significant_drop_z", label: "Belirgin düşüş (z)", hint: "Sınav ortalamasına göre göreli kayıp", group: "Düşüş" },
  { key: "subject_decline_exams", label: "Ders bazlı art arda düşüş", hint: "Aynı derste üst üste düşen sınav", group: "Düşüş" },
  { key: "below_average_z", label: "Ortalamanın altı (z)", hint: "Örn. -1: bir standart sapma altı", group: "Düşüş" },
  { key: "stagnation_exams", label: "Durağanlık (sınav)", hint: "Bu kadar sınavda ilerleme yoksa", group: "Durağanlık" },
  { key: "stagnation_min_gain", label: "Durağanlık en az artış (net)", hint: "Bu artışın altı durağan sayılır", group: "Durağanlık" },
  { key: "volatility_std", label: "Dalgalanma (net std)", hint: "Son sınavlarda standart sapma", group: "Durağanlık" },
  { key: "high_blank_ratio", label: "Yüksek boş oranı", hint: "0–1 arası, örn. 0,35", group: "Cevap davranışı" },
  { key: "high_wrong_ratio", label: "Yüksek yanlış oranı", hint: "0–1 arası, örn. 0,45", group: "Cevap davranışı" },
  { key: "absence_consecutive", label: "Art arda katılmama", hint: "Yalnızca beklenen liste olan sınavlarda", group: "Katılım ve hedef" },
  { key: "goal_gap_exams", label: "Hedefin altında kalma (sınav)", hint: "Hedefe bu kadar sınav ulaşılamazsa", group: "Katılım ve hedef" },
  { key: "outstanding_gain_net", label: "Olağanüstü artış (net)", hint: "Olumlu bildirim için", group: "Olumlu" },
  { key: "outstanding_gain_z", label: "Olağanüstü artış (z)", hint: "Olumlu bildirim için", group: "Olumlu" },
  { key: "steady_improvement_exams", label: "İstikrarlı yükseliş (sınav)", hint: "Üst üste artış", group: "Olumlu" },
  { key: "min_participants_for_z", label: "z için en az katılımcı", hint: "Daha az katılımlı sınavlarda z hesaplanmaz", group: "Olumlu" },
];

const num = (v: string) => Number(v.replace(",", "."));
const tr = (v: number | string) => String(v).replace(".", ",");

export function SystemTab() {
  const q = useApi<Settings>("/admin/settings");
  if (q.loading) return <Skeleton className="h-96" />;
  if (q.error || !q.data) return <ErrorState message={q.error?.message ?? "Yüklenemedi"} onRetry={q.reload} />;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Institution s={q.data} reload={q.reload} />
      <Ai s={q.data} />
      <Thresholds s={q.data} />
      <Retention s={q.data} />
    </div>
  );
}

async function save(key: string, value: object) {
  try {
    await api(`/admin/settings/${key}`, { method: "PUT", body: { value } });
    toast.success("Kaydedildi.");
    return true;
  } catch (e) {
    toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    return false;
  }
}

function Institution({ s, reload }: { s: Settings; reload: () => void }) {
  const [v, setV] = React.useState({ name: s.institution.name, subtitle: s.institution.subtitle });
  const [busy, setBusy] = React.useState(false);
  const [ver, setVer] = React.useState(0);
  const file = React.useRef<HTMLInputElement>(null);
  const upload = async (f: File) => {
    const fd = new FormData();
    fd.append("file", f);
    try {
      await uploadWithProgress("/admin/logo", fd, () => undefined);
      toast.success("Logo güncellendi. Yeni raporlarda kullanılır.");
      setVer((x) => x + 1);
      reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Logo yüklenemedi.");
    }
  };
  return (
    <Card>
      <CardHeader><div><CardTitle>Kurum bilgileri</CardTitle><CardDescription>PDF raporların başlığında ve kapak bilgisinde kullanılır.</CardDescription></div></CardHeader>
      <CardContent className="space-y-3">
        <Field label="Kurum adı"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="Alt başlık"><Input value={v.subtitle} onChange={(e) => setV({ ...v, subtitle: e.target.value })} /></Field>
        <Field label="Logo" hint="PNG veya JPG, en fazla 2 MB">
          <div className="flex items-center gap-3">
            <div className="flex size-16 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-2">
              {s.institution.logo_path ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${buildUrl("/admin/logo")}?v=${ver}`} alt="Kurum logosu" className="max-h-full max-w-full object-contain" />
              ) : <span className="text-xs text-muted">Yok</span>}
            </div>
            <input ref={file} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
            <Button variant="secondary" size="sm" onClick={() => file.current?.click()}><ImageUp className="size-4" /> Logo yükle</Button>
          </div>
        </Field>
        <Button loading={busy} onClick={async () => { setBusy(true); await save("institution", v); setBusy(false); }}>Kaydet</Button>
      </CardContent>
    </Card>
  );
}

function Ai({ s }: { s: Settings }) {
  const [v, setV] = React.useState({ ...s.ai, monthly_call_limit: String(s.ai.monthly_call_limit), max_output_tokens: String(s.ai.max_output_tokens) });
  const [busy, setBusy] = React.useState(false);
  const srv = s.server;
  const configured = srv.ai_provider === "none" ? false : srv.ai_provider === "openai" ? srv.openai_configured : srv.anthropic_configured;
  return (
    <Card>
      <CardHeader><div><CardTitle>Yapay zekâ analizi</CardTitle><CardDescription>Analizlere yalnızca anonim sayısal veriler gönderilir; ad, numara, telefon ve PDF gönderilmez.</CardDescription></div></CardHeader>
      <CardContent className="space-y-3">
        <dl className="grid grid-cols-2 gap-2 rounded-md border border-border p-3 text-sm">
          <dt className="text-muted">Sağlayıcı</dt><dd>{srv.ai_provider === "openai" ? "OpenAI" : srv.ai_provider === "anthropic" ? "Anthropic" : "Seçilmedi (kural tabanlı yöntem)"}</dd>
          {(srv.ai_provider === "openai" || srv.ai_provider === "anthropic") && <><dt className="text-muted">Model</dt><dd className="num">{srv.ai_provider === "openai" ? srv.openai_model : srv.anthropic_model}</dd></>}
          <dt className="text-muted">API anahtarı</dt><dd>{configured ? "Sunucuda tanımlı" : "Tanımlı değil"}</dd>
        </dl>
        {!configured && <Notice tone="warning">Sağlayıcı ve API anahtarı yalnızca sunucudaki .env dosyasından (PUSULA_AI_PROVIDER, PUSULA_ANTHROPIC_API_KEY veya PUSULA_OPENAI_API_KEY) tanımlanır. Anahtar yokken analizler kural tabanlı yedek yöntemle üretilir ve bu durum analizde belirtilir.</Notice>}
        <Switch checked={v.enabled} onCheckedChange={(x) => setV({ ...v, enabled: x })} label="Yapay zekâ ile analiz açık" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Aylık çağrı sınırı"><Input inputMode="numeric" value={v.monthly_call_limit} onChange={(e) => setV({ ...v, monthly_call_limit: e.target.value })} /></Field>
          <Field label="En fazla çıktı (token)"><Input inputMode="numeric" value={v.max_output_tokens} onChange={(e) => setV({ ...v, max_output_tokens: e.target.value })} /></Field>
        </div>
        <Button loading={busy} onClick={async () => {
          const lim = parseInt(v.monthly_call_limit), mx = parseInt(v.max_output_tokens);
          if (!(lim >= 0) || !(mx >= 200)) return toast.error("Sınır 0 veya üzeri, çıktı en az 200 olmalı.");
          setBusy(true); await save("ai", { enabled: v.enabled, monthly_call_limit: lim, max_output_tokens: mx }); setBusy(false);
        }}>Kaydet</Button>
      </CardContent>
    </Card>
  );
}

function Thresholds({ s }: { s: Settings }) {
  const [v, setV] = React.useState<Record<string, string>>(() => Object.fromEntries(Object.entries(s.alert_thresholds).map(([k, x]) => [k, tr(x)])));
  const [busy, setBusy] = React.useState(false);
  const groups = [...new Set(TH.map((t) => t.group))];
  const bad = TH.filter((t) => v[t.key] === undefined || v[t.key].trim() === "" || Number.isNaN(num(v[t.key])));
  return (
    <Card className="xl:col-span-2">
      <CardHeader><div><CardTitle>Erken uyarı eşikleri</CardTitle><CardDescription>Değişiklikler bir sonraki kural çalıştırmasında (sınav aktarımı veya Erken uyarılar sayfasındaki düğme) uygulanır.</CardDescription></div></CardHeader>
      <CardContent className="space-y-5">
        {groups.map((g) => (
          <div key={g}>
            <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">{g}</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TH.filter((t) => t.group === g).map((t) => (
                <Field key={t.key} label={t.label} hint={t.hint} error={bad.includes(t) ? "Sayı girin" : undefined}>
                  <Input inputMode="decimal" value={v[t.key] ?? ""} onChange={(e) => setV({ ...v, [t.key]: e.target.value })} />
                </Field>
              ))}
            </div>
          </div>
        ))}
        <Button loading={busy} disabled={bad.length > 0} onClick={async () => { setBusy(true); await save("alert_thresholds", Object.fromEntries(Object.entries(v).map(([k, x]) => [k, num(x)]))); setBusy(false); }}>Eşikleri kaydet</Button>
      </CardContent>
    </Card>
  );
}

function Retention({ s }: { s: Settings }) {
  const [v, setV] = React.useState<Record<string, string>>(() => Object.fromEntries(Object.entries(s.retention).map(([k, x]) => [k, String(x)])));
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const F = [
    { key: "import_files_days", label: "Yüklenen PDF dosyaları (gün)", hint: "Sınav sonuçları silinmez; yalnızca kaynak dosya" },
    { key: "audit_days", label: "İşlem geçmişi (gün)" },
    { key: "deleted_students_days", label: "Silinmiş öğrenciler (gün)", hint: "Bu süreden sonra kalıcı silinir" },
  ];
  const run = async () => {
    setBusy(true);
    try {
      const r = await api<{ removed_files: number; removed_audit: number; purged_students: number }>("/admin/retention/run", { method: "POST" });
      toast.success(`${r.removed_files} dosya, ${r.removed_audit} işlem kaydı ve ${r.purged_students} silinmiş öğrenci temizlendi.`);
      setConfirm(false);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Çalıştırılamadı.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="xl:col-span-2">
      <CardHeader><div><CardTitle>Veri saklama süreleri (KVKK)</CardTitle><CardDescription>Temizlik otomatik çalışmaz; yönetici onayıyla buradan başlatılır.</CardDescription></div></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          {F.map((f) => <Field key={f.key} label={f.label} hint={f.hint}><Input inputMode="numeric" value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} /></Field>)}
        </div>
        <div className="flex gap-2">
          <Button onClick={async () => {
            const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, parseInt(x)]));
            if (Object.values(out).some((x) => !(x >= 1))) return toast.error("Süreler en az 1 gün olmalı.");
            await save("retention", out);
          }}>Kaydet</Button>
          <Button variant="secondary" onClick={() => setConfirm(true)}><Trash2 className="size-4" /> Temizliği şimdi çalıştır</Button>
        </div>
      </CardContent>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} danger loading={busy} confirmText="Temizle" title="Saklama süresi dolan veriler silinsin mi?"
        description="Süresi dolan PDF dosyaları, eski işlem kayıtları ve süresi dolan silinmiş öğrenciler kalıcı olarak silinir. Bu işlem geri alınamaz; önce yedek almanız önerilir."
        onConfirm={run} />
    </Card>
  );
}
