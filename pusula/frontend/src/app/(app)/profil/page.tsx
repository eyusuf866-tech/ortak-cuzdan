"use client";

import * as React from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";

export default function ProfilePage() {
  const { me, meta } = useSession();
  const [v, setV] = React.useState({ current: "", next: "", again: "" });
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (v.next !== v.again) return toast.error("Yeni parolalar eşleşmiyor.");
    setBusy(true);
    try {
      await api("/auth/change-password", { method: "POST", body: { current_password: v.current, new_password: v.next } });
      toast.success("Parolanız değiştirildi. Diğer cihazlardaki oturumlar kapatıldı.");
      setV({ current: "", next: "", again: "" });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Parola değiştirilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const centerName = (id: number | null) => meta.centers.find((c) => c.id === id)?.name;
  const className = (id: number | null) => meta.classes.find((c) => c.id === id)?.name;
  return (
    <div className="max-w-3xl">
      <PageHeader title="Profilim" description="Hesap bilgileriniz ve parola değişikliği." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Hesap</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted">Ad soyad</dt><dd>{me.full_name}</dd>
              <dt className="text-muted">E-posta</dt><dd>{me.email}</dd>
              <dt className="text-muted">Rol</dt><dd>{me.role_name}</dd>
              <dt className="text-muted">Atamalar</dt>
              <dd>{me.assignments.length ? me.assignments.map((a) => [centerName(a.center_id), className(a.class_id), a.subject_code].filter(Boolean).join(" / ")).join(", ") : me.scope === "all" ? "Tüm merkezler" : "—"}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Parola değiştir</CardTitle><CardDescription>En az 10 karakter; büyük harf, küçük harf ve rakam içermeli.</CardDescription></div></CardHeader>
          <CardContent>
            <form className="space-y-3" onSubmit={submit}>
              <Field label="Mevcut parola"><Input type="password" autoComplete="current-password" required value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} /></Field>
              <Field label="Yeni parola"><Input type="password" autoComplete="new-password" required value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} /></Field>
              <Field label="Yeni parola (tekrar)"><Input type="password" autoComplete="new-password" required value={v.again} onChange={(e) => setV({ ...v, again: e.target.value })} /></Field>
              <Button type="submit" loading={busy}>Parolayı değiştir</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
