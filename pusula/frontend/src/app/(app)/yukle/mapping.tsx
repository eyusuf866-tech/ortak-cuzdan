"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/empty";
import { Select } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import type { Batch } from "./types";

const BASE: { value: string; label: string }[] = [
  { value: "ignore", label: "Kullanma" },
  { value: "name", label: "Ad soyad" },
  { value: "student_no", label: "Öğrenci no" },
  { value: "group", label: "Grup / sınıf" },
  { value: "total_net", label: "Toplam net" },
  { value: "score", label: "Puan" },
];
const MEASURE: Record<string, string> = { D: "doğru", Y: "yanlış", N: "net", P: "yüzde" };

export function MappingStep({ batch, subjects, onMapped }: { batch: Batch; subjects: { code: string; name: string }[]; onMapped: (b: Batch) => void }) {
  const prev = batch.parse_report?.preview;
  const n = prev?.column_count ?? 0;
  const [cols, setCols] = React.useState<string[]>(() => Array.from({ length: n }, () => "ignore"));
  const [busy, setBusy] = React.useState(false);
  const [errors, setErrors] = React.useState<string[]>([]);
  const opts = [...BASE, ...subjects.flatMap((s) => Object.entries(MEASURE).map(([m, l]) => ({ value: `${s.code}.${m}`, label: `${s.name} ${l}` })))];
  const sample = (prev?.rows ?? []).filter((r) => r.cells.length === n).slice(0, 8);

  const submit = async () => {
    setBusy(true);
    setErrors([]);
    try {
      const b = await api<Batch>(`/imports/${batch.id}/mapping`, { method: "POST", body: { columns: cols } });
      toast.success("Sütun eşleştirmesi uygulandı.");
      onMapped(b);
    } catch (e) {
      if (e instanceof ApiError) {
        const d = (e.data as { detail?: { errors?: string[] } } | null)?.detail;
        setErrors(d?.errors ?? [e.message]);
      } else setErrors(["Uygulanamadı."]);
    } finally {
      setBusy(false);
    }
  };

  if (!prev || !n) {
    return (
      <Notice tone="danger">
        Dosyada okunabilir bir tablo bulunamadı. Taranmış (görüntü) PDF olabilir; OCR sunucuda kuruluysa otomatik denenir. Dosyayı kaynağından metin içeren PDF olarak almayı deneyin.
      </Notice>
    );
  }
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Sütun eşleştirmesi gerekli</CardTitle>
          <CardDescription>Bu PDF biçimi tanınmadı ({batch.parse_report?.error}). Her sütunun ne olduğunu seçin; doğru ve yanlış sütunları her ders için zorunludur.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {errors.length > 0 && <Notice tone="danger"><ul className="list-disc pl-4">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Notice>}
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="text-xs">
            <thead className="bg-surface-2">
              <tr>
                {cols.map((c, i) => (
                  <th key={i} className="min-w-32 p-1.5">
                    <Select className="h-8 text-xs" aria-label={`${i + 1}. sütun`} value={c} onChange={(e) => setCols(cols.map((x, k) => (k === i ? e.target.value : x)))}>
                      {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </Select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sample.map((r, k) => (
                <tr key={k} className="border-t border-border">
                  {r.cells.map((c, i) => <td key={i} className="num whitespace-nowrap px-2 py-1">{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">Sütun sayısı farklı olan satırlar eşleştirmeden sonra hatalı olarak işaretlenir ve önizlemede düzeltilebilir.</p>
        <Button loading={busy} onClick={submit}>Eşleştirmeyi uygula</Button>
      </CardContent>
    </Card>
  );
}
