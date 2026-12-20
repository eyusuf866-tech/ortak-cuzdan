"use client";

import * as React from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useSession } from "@/lib/session";

export type Meta = {
  exam_type_id: string; academic_year_id: string; center_id: string; group_id: string; class_id: string;
  /** Sınava giren gruplar (ör. 12. sınıf ve mezun aynı sınava girebilir) */
  group_ids: string[]; new_student_group_id: string;
  exam_name: string; exam_date: string; publisher: string; grade_label: string; description: string; expected_from_roster: boolean;
};

export function emptyMeta(f: { yearId: number | null; centerId: number | null; examTypeId: number | null }): Meta {
  return {
    exam_type_id: f.examTypeId ? String(f.examTypeId) : "", academic_year_id: f.yearId ? String(f.yearId) : "", center_id: f.centerId ? String(f.centerId) : "",
    group_id: "", class_id: "", group_ids: [], new_student_group_id: "", exam_name: "", exam_date: new Date().toISOString().slice(0, 10), publisher: "", grade_label: "", description: "", expected_from_roster: false,
  };
}

export function metaErrors(m: Meta, forCommit: boolean): Record<string, string> {
  const e: Record<string, string> = {};
  if (!m.exam_type_id) e.exam_type_id = "Sınav türü seçin.";
  if (!m.academic_year_id) e.academic_year_id = "Eğitim yılı seçin.";
  if (!m.center_id) e.center_id = "Merkez seçin.";
  if (forCommit && !m.exam_name.trim()) e.exam_name = "Sınav adı gerekli.";
  if (forCommit && !m.exam_date) e.exam_date = "Sınav tarihi gerekli.";
  if (m.expected_from_roster && !m.group_ids.length) e.group_id = "Katılım listesi için en az bir grup seçilmeli.";
  return e;
}

export function MetaForm({ value, onChange, errors, lockCore }: { value: Meta; onChange: (m: Meta) => void; errors: Record<string, string>; lockCore?: boolean }) {
  const { meta, me } = useSession();
  const set = (k: keyof Meta) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });
  const et = meta?.exam_types.find((t) => String(t.id) === value.exam_type_id);
  const groups = meta?.groups.filter((g) => g.is_active && (!et || g.exam_family === et.family)) ?? [];
  const classes = meta?.classes.filter((c) => c.is_active && String(c.center_id) === value.center_id && String(c.academic_year_id) === value.academic_year_id && (!value.group_id || !c.group_id || String(c.group_id) === value.group_id)) ?? [];
  const allowedCenters = me?.scope === "all" ? meta?.centers : meta?.centers.filter((c) => me?.assignments.some((a) => a.center_id === c.id) ?? true);
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Field label="Sınav türü" error={errors.exam_type_id}>
        <Select value={value.exam_type_id} disabled={lockCore} onChange={(e) => onChange({ ...value, exam_type_id: e.target.value, group_id: "", group_ids: [], new_student_group_id: "" })}>
          <option value="">Seçin</option>
          {meta?.exam_types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
      </Field>
      <Field label="Eğitim yılı" error={errors.academic_year_id}>
        <Select value={value.academic_year_id} disabled={lockCore} onChange={set("academic_year_id")}>
          <option value="">Seçin</option>
          {meta?.academic_years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
        </Select>
      </Field>
      <Field label="Merkez" error={errors.center_id}>
        <Select value={value.center_id} disabled={lockCore} onChange={(e) => onChange({ ...value, center_id: e.target.value, class_id: "" })}>
          <option value="">Seçin</option>
          {allowedCenters?.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Sınav adı" error={errors.exam_name} className="md:col-span-2">
        <Input value={value.exam_name} onChange={set("exam_name")} placeholder="Örn. LGS Genel Deneme 3" />
      </Field>
      <Field label="Sınav tarihi" error={errors.exam_date}>
        <Input type="date" value={value.exam_date} onChange={set("exam_date")} />
      </Field>
      <Field label="Sınava giren gruplar" hint="Birden fazla seçilebilir (ör. 12. sınıf ve mezun)" error={errors.group_id}>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 rounded-md border border-border px-3 py-2">
          {groups.length === 0 && <span className="text-xs text-muted">Bu sınav türü için grup yok.</span>}
          {groups.map((g) => {
            const id = String(g.id);
            const on = value.group_ids.includes(id);
            return (
              <label key={g.id} className="inline-flex cursor-pointer items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--color-primary)]"
                  checked={on}
                  onChange={() => {
                    const ids = on ? value.group_ids.filter((x) => x !== id) : [...value.group_ids, id];
                    onChange({
                      ...value, group_ids: ids, group_id: ids.length === 1 ? ids[0] : "", class_id: ids.length === 1 ? value.class_id : "",
                      new_student_group_id: ids.includes(value.new_student_group_id) ? value.new_student_group_id : (ids[0] ?? ""),
                    });
                  }}
                />
                {g.name}
              </label>
            );
          })}
        </div>
      </Field>
      {value.group_ids.length > 1 && (
        <Field label="Yeni öğrencilerin grubu" hint="Sonuçlar her öğrencinin kendi grubuna yazılır; bu yalnızca yeni eklenenler için.">
          <Select value={value.new_student_group_id} onChange={set("new_student_group_id")}>
            {value.group_ids.map((id) => <option key={id} value={id}>{groups.find((g) => String(g.id) === id)?.name ?? id}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Sınıf" hint="Tek sınıfa ait sonuçlarsa">
        <Select value={value.class_id} onChange={set("class_id")}>
          <option value="">Birden fazla / belirtilmedi</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
      </Field>
      <Field label="Yayınevi" hint="İsteğe bağlı">
        <Input value={value.publisher} onChange={set("publisher")} list="publishers" />
        <datalist id="publishers">{meta?.publishers.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      </Field>
      <Field label="Açıklama" className="md:col-span-3">
        <Textarea rows={2} value={value.description} onChange={set("description")} />
      </Field>
      <div className="md:col-span-3">
        <Switch
          checked={value.expected_from_roster}
          onCheckedChange={(v) => onChange({ ...value, expected_from_roster: v })}
          label="Seçilen grupların kayıtlı öğrencilerini beklenen katılımcı listesi olarak kullan (girmeyenler 'katılmadı' sayılır)"
        />
        <p className="mt-1 pl-11 text-xs text-muted">Kapalıyken devamsızlık hesaplanmaz; sınava girmeyen öğrencinin sonucu sıfır sayılmaz, yalnızca boş kalır.</p>
      </div>
    </div>
  );
}

export function metaPayload(m: Meta) {
  return {
    exam_type_id: Number(m.exam_type_id), academic_year_id: Number(m.academic_year_id), center_id: Number(m.center_id),
    group_id: m.group_ids.length === 1 ? Number(m.group_ids[0]) : null, group_ids: m.group_ids.map(Number),
    new_student_group_id: m.new_student_group_id ? Number(m.new_student_group_id) : m.group_ids[0] ? Number(m.group_ids[0]) : null, class_id: m.class_id ? Number(m.class_id) : null,
    exam_name: m.exam_name.trim() || null, exam_date: m.exam_date || null, publisher: m.publisher.trim() || null,
    grade_label: m.grade_label || null, description: m.description.trim() || null, expected_from_roster: m.expected_from_roster,
  };
}

export function metaFromBatch(x: Record<string, string | number | boolean | null | number[]>): Meta {
  const s = (k: string) => (x[k] === null || x[k] === undefined ? "" : String(x[k]));
  const gids = Array.isArray(x.group_ids) ? x.group_ids.map(String) : x.group_id ? [String(x.group_id)] : [];
  return {
    exam_type_id: s("exam_type_id"), academic_year_id: s("academic_year_id"), center_id: s("center_id"), group_id: s("group_id"), class_id: s("class_id"),
    group_ids: gids, new_student_group_id: s("new_student_group_id") || (gids[0] ?? ""),
    exam_name: s("exam_name"), exam_date: s("exam_date"), publisher: s("publisher"), grade_label: s("grade_label"), description: s("description"),
    expected_from_roster: !!x.expected_from_roster,
  };
}
