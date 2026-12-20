"use client";

import { Compass } from "lucide-react";
import * as React from "react";
import { VersionTag } from "@/components/layout/version";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";

export default function LoginPage() {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api("/auth/login", { method: "POST", body: { email, password } });
      const next = new URLSearchParams(window.location.search).get("next");
      window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Giriş yapılamadı.");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary text-white dark:text-[#0b0f17]">
            <Compass className="size-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-wide">PUSULA</h1>
            <p className="text-xs text-muted">Akademik Gelişim ve Rehberlik Sistemi</p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <div>
            <h2 className="text-base font-semibold">Oturum açın</h2>
            <p className="mt-1 text-xs text-muted">Kurum tarafından size verilen e-posta ve parola ile giriş yapın.</p>
          </div>
          <Field label="E-posta">
            <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Field label="Parola">
            <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-xs text-danger">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" loading={loading}>
            Giriş yap
          </Button>
        </form>
        <p className="mt-6 text-center text-[11px] text-muted">Öğrenci verileri kişisel veridir. Yalnızca yetkili kullanıcılar erişebilir.</p>
        <VersionTag className="mt-2 text-center" />
      </div>
    </div>
  );
}
