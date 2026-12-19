"use client";

import { Pencil, Plus } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/empty";
import { Field, Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";

type FieldDef = { key: string; label: string; type?: "text" | "date" | "number" | "bool" | "select"; options?: { value: string; label: string }[]; required?: boolean; disabledOnEdit?: boolean; hint?: string };
type Editing = { title: string; path: string; method: "POST" | "PUT"; fields: FieldDef[]; values: Record<string, unknown> };

export function OrgTab() {
  const { meta, can, reloadMeta } = useSession();
  const [ed, setEd] = React.useState<Editing | null>(null);
  const org = can("org.manage");
  const opt = <T extends { id: number; name: string }>(xs: T[]) => xs.map((x) => ({ value: String(x.id), label: x.name }));
  const fields = Array.isArray(meta.fields) ? meta.fields : Object.values(meta.fields);

  const centerF: FieldDef[] = [
    { key: "name", label: "Merkez adı", required: true }, { key: "short_name", label: "Kısa ad" }, { key: "address", label: "Adres" }, { key: "is_active", label: "Etkin", type: "bool" },
  ];
  const yearF: FieldDef[] = [
    { key: "name", label: "Ad", required: true, hint: "Örn. 2026-2027" }, { key: "start_date", label: "Başlangıç", type: "date", required: true },
    { key: "end_date", label: "Bitiş", type: "date", required: true }, { key: "is_current", label: "Güncel eğitim yılı", type: "bool" },
  ];
  const groupF: FieldDef[] = [
    { key: "name", label: "Grup adı", required: true, hint: "Örn. LGS, TYT, Mezun" },
    { key: "exam_family", label: "Sınav ailesi", type: "select", options: ["LGS", "YKS"].map((x) => ({ value: x, label: x })) },
    { key: "is_active", label: "Etkin", type: "bool" },
  ];
  const classF: FieldDef[] = [
    { key: "name", label: "Sınıf adı", required: true }, { key: "center_id", label: "Merkez", type: "select", options: opt(meta.centers), required: true },
    { key: "academic_year_id", label: "Eğitim yılı", type: "select", options: opt(meta.academic_years), required: true },
    { key: "group_id", label: "Grup", type: "select", options: opt(meta.groups), required: true },
    { key: "field", label: "Alan (YKS)", type: "select", options: fields.map((f) => ({ value: f, label: f })) }, { key: "is_active", label: "Etkin", type: "bool" },
  ];
  const subjF: FieldDef[] = [
    { key: "code", label: "Kod", required: true, disabledOnEdit: true, hint: "Küçük harf, boşluksuz (örn. fizik)" }, { key: "name", label: "Ders adı", required: true },
    { key: "question_count", label: "Varsayılan soru sayısı", type: "number", required: true },
  ];

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {!org && <Notice className="xl:col-span-2">Merkez, yıl, grup ve sınıf tanımlarını değiştirme yetkiniz yok; yalnızca görüntüleyebilirsiniz.</Notice>}
      <Section title="Merkezler" desc="Kurs merkezleri" onAdd={org ? () => setEd({ title: "Yeni merkez", path: "/centers", method: "POST", fields: centerF, values: { is_active: true } }) : undefined}>
        {meta.centers.map((c) => (
          <Row key={c.id} main={c.name} sub={[c.short_name, c.address].filter(Boolean).join(" · ")} badge={c.is_active ? null : "Pasif"}
            onEdit={org ? () => setEd({ title: "Merkezi düzenle", path: `/centers/${c.id}`, method: "PUT", fields: centerF, values: { ...c } }) : undefined} />
        ))}
      </Section>
      <Section title="Eğitim yılları" desc="Güncel yıl üst çubukta varsayılan olarak seçilir" onAdd={org ? () => setEd({ title: "Yeni eğitim yılı", path: "/academic-years", method: "POST", fields: yearF, values: { is_current: false } }) : undefined}>
        {meta.academic_years.map((y) => (
          <Row key={y.id} main={y.name} sub={`${fmtDate(y.start_date)} – ${fmtDate(y.end_date)}`} badge={y.is_current ? "Güncel" : null} badgeTone="primary"
            onEdit={org ? () => setEd({ title: "Eğitim yılını düzenle", path: `/academic-years/${y.id}`, method: "PUT", fields: yearF, values: { ...y } }) : undefined} />
        ))}
      </Section>
      <Section title="Gruplar" desc="Öğrenci grupları (PDF'teki Grup sütunuyla eşleşir)" onAdd={org ? () => setEd({ title: "Yeni grup", path: "/groups", method: "POST", fields: groupF, values: { exam_family: "LGS", is_active: true } }) : undefined}>
        {meta.groups.map((g) => (
          <Row key={g.id} main={g.name} sub={g.exam_family} badge={g.is_active ? null : "Pasif"}
            onEdit={org ? () => setEd({ title: "Grubu düzenle", path: `/groups/${g.id}`, method: "PUT", fields: groupF, values: { ...g } }) : undefined} />
        ))}
      </Section>
      <Section title="Sınıflar" desc="Merkez ve eğitim yılına göre" onAdd={org ? () => setEd({ title: "Yeni sınıf", path: "/classes", method: "POST", fields: classF, values: { is_active: true } }) : undefined}>
        {meta.classes.length === 0 && <p className="px-5 py-3 text-sm text-muted">Tanımlı sınıf yok.</p>}
        {meta.classes.map((c) => (
          <Row key={c.id} main={c.name}
            sub={[meta.centers.find((x) => x.id === c.center_id)?.name, meta.academic_years.find((x) => x.id === c.academic_year_id)?.name, meta.groups.find((x) => x.id === c.group_id)?.name, c.field].filter(Boolean).join(" · ")}
            badge={c.is_active ? null : "Pasif"}
            onEdit={org ? () => setEd({ title: "Sınıfı düzenle", path: `/classes/${c.id}`, method: "PUT", fields: classF, values: { ...c } }) : undefined} />
        ))}
      </Section>
      {meta.exam_types.map((t) => (
        <Section key={t.id} title={`${t.name} dersleri`} desc={`Net hesabı: doğru − yanlış / ${t.wrong_divisor}. Soru sayısı her sınav aktarımında ayrıca değiştirilebilir.`}
          onAdd={can("settings.manage") ? () => setEd({ title: `${t.name} için yeni ders`, path: `/exam-types/${t.id}/subjects`, method: "POST", fields: subjF, values: {} }) : undefined}>
          {t.subjects.map((s) => (
            <Row key={s.id} main={s.name} sub={`${s.code} · ${s.question_count} soru`}
              onEdit={can("settings.manage") ? () => setEd({ title: "Dersi düzenle", path: `/subjects/${s.id}`, method: "PUT", fields: subjF, values: { ...s } }) : undefined} />
          ))}
        </Section>
      ))}
      {ed && <EditDialog ed={ed} onClose={() => setEd(null)} onSaved={async () => { setEd(null); await reloadMeta(); }} />}
    </div>
  );
}

function Section({ title, desc, onAdd, children }: { title: string; desc?: string; onAdd?: () => void; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <div><CardTitle>{title}</CardTitle>{desc && <CardDescription>{desc}</CardDescription>}</div>
        {onAdd && <Button size="sm" variant="secondary" onClick={onAdd}><Plus className="size-4" /> Ekle</Button>}
      </CardHeader>
      <ul className="max-h-80 divide-y divide-border overflow-auto">{children}</ul>
    </Card>
  );
}

function Row({ main, sub, badge, badgeTone = "neutral", onEdit }: { main: string; sub?: string; badge?: string | null; badgeTone?: "neutral" | "primary"; onEdit?: () => void }) {
  return (
    <li className="flex items-center justify-between gap-3 px-5 py-2 text-sm">
      <div className="min-w-0"><div className="truncate">{main} {badge && <Badge tone={badgeTone} className="ml-1">{badge}</Badge>}</div>{sub && <div className="truncate text-xs text-muted">{sub}</div>}</div>
      {onEdit && <Button size="icon-sm" variant="ghost" onClick={onEdit} aria-label={`${main} düzenle`}><Pencil className="size-4" /></Button>}
    </li>
  );
}

function EditDialog({ ed, onClose, onSaved }: { ed: Editing; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = React.useState<Record<string, unknown>>(() => Object.fromEntries(ed.fields.map((f) => [f.key, ed.values[f.key] ?? (f.type === "bool" ? false : "")])));
  const [busy, setBusy] = React.useState(false);
  const submit = async () => {
    const missing = ed.fields.find((f) => f.required && (v[f.key] === "" || v[f.key] == null));
    if (missing) return toast.error(`${missing.label} gerekli.`);
    const body: Record<string, unknown> = {};
    for (const f of ed.fields) {
      const x = v[f.key];
      if (f.type === "number" || (f.type === "select" && f.key.endsWith("_id"))) body[f.key] = x === "" ? null : Number(x);
      else body[f.key] = x === "" ? null : x;
    }
    setBusy(true);
    try {
      await api(ed.path, { method: ed.method, body });
      toast.success("Kaydedildi.");
      onSaved();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={ed.title} footer={<><Button variant="secondary" onClick={onClose}>Vazgeç</Button><Button loading={busy} onClick={submit}>Kaydet</Button></>}>
      <div className="space-y-3">
        {ed.fields.map((f) => f.type === "bool" ? (
          <Switch key={f.key} checked={!!v[f.key]} onCheckedChange={(x) => setV({ ...v, [f.key]: x })} label={f.label} />
        ) : (
          <Field key={f.key} label={f.label + (f.required ? " *" : "")} hint={f.hint}>
            {f.type === "select" ? (
              <Select value={String(v[f.key] ?? "")} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>
                <option value="">{f.required ? "Seçin" : "—"}</option>
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            ) : (
              <Input type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "numeric" : undefined} disabled={f.disabledOnEdit && ed.method === "PUT"}
                value={String(v[f.key] ?? "")} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            )}
          </Field>
        ))}
      </div>
    </Dialog>
  );
}
