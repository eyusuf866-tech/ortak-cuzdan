"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { columnHelper, DataTable } from "@/components/ui/data-table";
import { Dialog } from "@/components/ui/dialog";
import { ErrorState, Notice } from "@/components/ui/empty";
import { Field, Input, Select } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

type Assign = { center_id: number | null; class_id: number | null; subject_code: string | null };
type U = { id: string; email: string; full_name: string; role: string; role_name: string; is_active: boolean; last_login_at: string | null; assignments: (Assign & { id: number })[] };
type Roles = { roles: { code: string; name: string; scope: string; permissions: string[] }[]; permissions: Record<string, string> };
const SCOPE: Record<string, string> = { all: "Tüm merkezler", center: "Atandığı merkez(ler)", class: "Atandığı sınıf/ders", advisor: "Danışmanı olduğu öğrenciler" };

const ch = columnHelper<U>();

export function UsersTab() {
  const { me, meta } = useSession();
  const users = useApi<U[]>("/users");
  const roles = useApi<Roles>("/users/roles");
  const [ed, setEd] = React.useState<U | "new" | null>(null);
  const cols = React.useMemo(() => [
    ch.accessor("full_name", { header: "Ad soyad", meta: { label: "Ad soyad" }, cell: (c) => <span>{c.getValue()} {!c.row.original.is_active && <Badge className="ml-1">Pasif</Badge>}</span> }),
    ch.accessor("email", { header: "E-posta", meta: { label: "E-posta" } }),
    ch.accessor("role_name", { header: "Rol", meta: { label: "Rol" } }),
    ch.accessor((u) => u.assignments.map((a) => [meta.centers.find((c) => c.id === a.center_id)?.short_name || meta.centers.find((c) => c.id === a.center_id)?.name, meta.classes.find((c) => c.id === a.class_id)?.name, a.subject_code].filter(Boolean).join(" / ")).join(", "), { id: "assign", header: "Atamalar", meta: { label: "Atamalar" }, cell: (c) => <span className="text-xs text-muted">{c.getValue() || "—"}</span> }),
    ch.accessor("last_login_at", { header: "Son giriş", meta: { label: "Son giriş" }, cell: (c) => fmtDate(c.getValue(), true) }),
    ch.display({ id: "edit", header: "", cell: (c) => <Button size="icon-sm" variant="ghost" aria-label="Düzenle" onClick={() => setEd(c.row.original)}><Pencil className="size-4" /></Button> }),
  ], [meta]);
  if (users.loading || roles.loading) return <Skeleton className="h-96" />;
  if (users.error || roles.error) return <ErrorState message={(users.error ?? roles.error)!.message} onRetry={() => { users.reload(); roles.reload(); }} />;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div><CardTitle>Kullanıcılar</CardTitle><CardDescription>Yetkiler hem arayüzde hem sunucuda uygulanır. Rol veya durum değişince kullanıcının açık oturumları kapanır.</CardDescription></div>
          <Button size="sm" onClick={() => setEd("new")}><Plus className="size-4" /> Kullanıcı ekle</Button>
        </CardHeader>
        <DataTable data={users.data ?? []} columns={cols} />
      </Card>
      <Card>
        <CardHeader><div><CardTitle>Roller ve yetkiler</CardTitle><CardDescription>Rollerin yetkileri sabittir; kullanıcılara rol ve atama verilerek erişim belirlenir.</CardDescription></div></CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs text-muted"><tr><th className="px-4 py-2 text-left font-medium">Yetki</th>{roles.data!.roles.map((r) => <th key={r.code} className="px-3 py-2 text-center font-medium">{r.name}<div className="font-normal">{SCOPE[r.scope]}</div></th>)}</tr></thead>
            <tbody>{Object.entries(roles.data!.permissions).map(([p, label]) => (
              <tr key={p} className="border-t border-border"><td className="px-4 py-1.5">{label}</td>{roles.data!.roles.map((r) => <td key={r.code} className="text-center">{r.permissions.includes(p) ? <span className="text-success" aria-label="var">●</span> : <span className="text-muted/40" aria-label="yok">–</span>}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
      {ed && <UserDialog u={ed === "new" ? null : ed} self={me.id} roles={roles.data!.roles} onClose={() => setEd(null)} onSaved={() => { setEd(null); users.reload(); }} />}
    </div>
  );
}

function UserDialog({ u, self, roles, onClose, onSaved }: { u: U | null; self: string; roles: Roles["roles"]; onClose: () => void; onSaved: () => void }) {
  const { meta } = useSession();
  const [v, setV] = React.useState({ email: u?.email ?? "", full_name: u?.full_name ?? "", role: u?.role ?? "advisor", password: "", is_active: u?.is_active ?? true });
  const [as, setAs] = React.useState<Assign[]>(u?.assignments.map(({ center_id, class_id, subject_code }) => ({ center_id, class_id, subject_code })) ?? []);
  const [busy, setBusy] = React.useState(false);
  const scope = roles.find((r) => r.code === v.role)?.scope;
  const subjects = [...new Map(meta.exam_types.flatMap((t) => t.subjects).map((s) => [s.code, s])).values()];
  const submit = async () => {
    if (!v.email.includes("@") || !v.full_name.trim()) return toast.error("Ad ve geçerli bir e-posta girin.");
    if (!u && !v.password) return toast.error("Yeni kullanıcı için parola gerekli.");
    if (scope !== "all" && scope !== "advisor" && !as.some((a) => a.center_id || a.class_id)) return toast.error("Bu rol için en az bir merkez veya sınıf ataması gerekli.");
    setBusy(true);
    try {
      await api(u ? `/users/${u.id}` : "/users", { method: u ? "PUT" : "POST", body: { ...v, password: v.password || null, assignments: scope === "all" ? [] : as } });
      toast.success("Kaydedildi.");
      onSaved();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  };
  const setA = (i: number, p: Partial<Assign>) => setAs(as.map((a, j) => (j === i ? { ...a, ...p } : a)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} size="lg" title={u ? "Kullanıcıyı düzenle" : "Yeni kullanıcı"} footer={<><Button variant="secondary" onClick={onClose}>Vazgeç</Button><Button loading={busy} onClick={submit}>Kaydet</Button></>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ad soyad *"><Input value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} /></Field>
          <Field label="E-posta *"><Input type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
          <Field label="Rol"><Select value={v.role} disabled={u?.id === self} onChange={(e) => setV({ ...v, role: e.target.value })}>{roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</Select></Field>
          <Field label={u ? "Yeni parola" : "Parola *"} hint={u ? "Boş bırakılırsa değişmez" : "En az 10 karakter; büyük harf, küçük harf ve rakam"}><Input type="password" autoComplete="new-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></Field>
        </div>
        {u?.id !== self && <Switch checked={v.is_active} onCheckedChange={(x) => setV({ ...v, is_active: x })} label="Hesap etkin" />}
        <div>
          <div className="mb-1 text-sm font-medium">Erişim kapsamı: {scope ? SCOPE[scope] : ""}</div>
          {scope === "all" ? <Notice>Bu rol tüm merkezlere erişir; atama gerekmez.</Notice> : (
            <div className="space-y-2">
              {scope === "advisor" && <Notice>Danışman öğretmen, öğrenci kaydında danışmanı olarak seçildiği öğrencileri görür. Merkez ataması isteğe bağlıdır.</Notice>}
              {as.map((a, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                  <Select aria-label="Merkez" value={a.center_id ?? ""} onChange={(e) => setA(i, { center_id: e.target.value ? Number(e.target.value) : null, class_id: null })}><option value="">Merkez</option>{meta.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                  <Select aria-label="Sınıf" value={a.class_id ?? ""} onChange={(e) => setA(i, { class_id: e.target.value ? Number(e.target.value) : null })}><option value="">Tüm sınıflar</option>{meta.classes.filter((c) => !a.center_id || c.center_id === a.center_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                  <Select aria-label="Ders" value={a.subject_code ?? ""} onChange={(e) => setA(i, { subject_code: e.target.value || null })}><option value="">Tüm dersler</option>{subjects.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}</Select>
                  <Button size="icon" variant="ghost" aria-label="Atamayı kaldır" onClick={() => setAs(as.filter((_, j) => j !== i))}><Trash2 className="size-4" /></Button>
                </div>
              ))}
              <Button size="sm" variant="secondary" onClick={() => setAs([...as, { center_id: null, class_id: null, subject_code: null }])}><Plus className="size-4" /> Atama ekle</Button>
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
