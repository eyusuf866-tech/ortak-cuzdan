"use client";

import { Target } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { fmt, fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import type { StudentResp } from "./types";

type Goal = { id: number; exam_type_id: number; subject_id: number | null; target_net: number | null; target_score: number | null; target_date: string | null; description: string | null; status: string; created_at: string | null };
const STATUS: Record<string, { label: string; tone: "success" | "neutral" | "warning" | "danger" }> = {
  active: { label: "Aktif", tone: "success" },
  achieved: { label: "Ulaşıldı", tone: "success" },
  replaced: { label: "Yenisiyle değişti", tone: "neutral" },
  cancelled: { label: "İptal", tone: "neutral" },
};
const blank = { subject_id: "", target_net: "", target_score: "", target_date: "", description: "", status: "active" };

export function GoalsTab({ data, onChanged }: { data: StudentResp; onChanged: () => void }) {
  const { can, meta } = useSession();
  const q = useApi<Goal[]>(`/students/${data.student.id}/goals`);
  const [form, setForm] = React.useState<typeof blank | null>(null);
  const [editId, setEditId] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const et = meta?.exam_types.find((e) => e.id === data.exam_type.id);
  const subjName = (id: number | null) => (id === null ? "Toplam" : meta?.exam_types.flatMap((e) => e.subjects).find((s) => s.id === id)?.name ?? "Ders");

  const save = async () => {
    if (!form) return;
    setBusy(true);
    const body = {
      exam_type_id: data.exam_type.id,
      subject_id: form.subject_id ? Number(form.subject_id) : null,
      target_net: form.target_net ? Number(form.target_net.replace(",", ".")) : null,
      target_score: form.target_score ? Number(form.target_score.replace(",", ".")) : null,
      target_date: form.target_date || null,
      description: form.description || null,
      status: form.status,
    };
    try {
      await api(editId ? `/students/${data.student.id}/goals/${editId}` : `/students/${data.student.id}/goals`, { method: editId ? "PUT" : "POST", body });
      toast.success("Hedef kaydedildi.");
      setForm(null);
      q.reload();
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };

  const goals = (q.data || []).filter((g) => g.exam_type_id === data.exam_type.id);
  const m = data.metrics;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{data.exam_type.code} hedefleri</CardTitle>
          {can("guidance.edit") && (
            <Button size="sm" onClick={() => { setEditId(null); setForm({ ...blank }); }}>
              <Target className="size-4" /> Yeni hedef
            </Button>
          )}
        </CardHeader>
        {m.goal.target_net !== null && (
          <div className="grid gap-3 border-b border-border px-5 pb-4 sm:grid-cols-3">
            <div><div className="text-xs text-muted">Aktif hedef net</div><div className="num text-lg font-semibold">{fmt(m.goal.target_net)}</div></div>
            <div><div className="text-xs text-muted">Son net</div><div className="num text-lg font-semibold">{fmt(m.last_net)}</div></div>
            <div><div className="text-xs text-muted">Hedefe kalan</div><div className="num text-lg font-semibold">{m.goal_gap_net !== null ? fmt(m.goal_gap_net) : "—"}</div></div>
          </div>
        )}
        {q.loading ? (
          <div className="space-y-2 p-5"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
        ) : q.error ? (
          <ErrorState message={q.error.message} onRetry={q.reload} />
        ) : !goals.length ? (
          <EmptyState icon={Target} title="Henüz hedef belirlenmemiş" description="Hedef belirlendiğinde profilde hedefe kalan net gösterilir." />
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>
                <th className="px-4 py-2 text-left font-medium">Kapsam</th>
                <th className="px-4 py-2 text-right font-medium">Hedef net</th>
                <th className="px-4 py-2 text-right font-medium">Hedef puan</th>
                <th className="px-4 py-2 text-left font-medium">Tarih</th>
                <th className="px-4 py-2 text-left font-medium">Açıklama</th>
                <th className="px-4 py-2 text-left font-medium">Durum</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {goals.map((g) => (
                <tr key={g.id} className="border-t border-border">
                  <td className="px-4 py-2">{subjName(g.subject_id)}</td>
                  <td className="num px-4 py-2 text-right">{fmt(g.target_net)}</td>
                  <td className="num px-4 py-2 text-right">{fmt(g.target_score)}</td>
                  <td className="px-4 py-2">{fmtDate(g.target_date)}</td>
                  <td className="max-w-xs truncate px-4 py-2 text-muted">{g.description || "—"}</td>
                  <td className="px-4 py-2"><Badge tone={STATUS[g.status]?.tone ?? "neutral"}>{STATUS[g.status]?.label ?? g.status}</Badge></td>
                  <td className="px-4 py-2 text-right">
                    {can("guidance.edit") && (
                      <Button size="sm" variant="ghost" onClick={() => {
                        setEditId(g.id);
                        setForm({ subject_id: g.subject_id ? String(g.subject_id) : "", target_net: g.target_net !== null ? String(g.target_net) : "", target_score: g.target_score !== null ? String(g.target_score) : "", target_date: g.target_date || "", description: g.description || "", status: g.status });
                      }}>Düzenle</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Dialog
        open={!!form}
        onOpenChange={(v) => !v && setForm(null)}
        title={editId ? "Hedefi düzenle" : "Yeni hedef"}
        description="Toplam için yeni aktif hedef eklendiğinde önceki aktif hedef 'yenisiyle değişti' olarak işaretlenir."
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Vazgeç</Button><Button loading={busy} onClick={save}>Kaydet</Button></>}
      >
        {form && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kapsam">
              <Select value={form.subject_id} onChange={(e) => setForm({ ...form, subject_id: e.target.value })}>
                <option value="">Toplam net</option>
                {et?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="Durum">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="Hedef net"><Input inputMode="decimal" value={form.target_net} onChange={(e) => setForm({ ...form, target_net: e.target.value })} /></Field>
            <Field label="Hedef puan"><Input inputMode="decimal" value={form.target_score} onChange={(e) => setForm({ ...form, target_score: e.target.value })} /></Field>
            <Field label="Hedef tarihi"><Input type="date" value={form.target_date} onChange={(e) => setForm({ ...form, target_date: e.target.value })} /></Field>
            <Field label="Açıklama" className="sm:col-span-2"><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}
