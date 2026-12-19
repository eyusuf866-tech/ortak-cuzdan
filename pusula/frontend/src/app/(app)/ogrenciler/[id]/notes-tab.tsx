"use client";

import { NotebookPen, Trash2 } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/empty";
import { Select, Textarea } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

type Note = { id: number; note: string; category: string; author: string | null; author_id: string | null; created_at: string | null };
const CATS: Record<string, string> = { genel: "Genel", akademik: "Akademik", devamsizlik: "Devam", hedef: "Hedef", veli: "Veli", diger: "Diğer" };

export function NotesTab({ studentId }: { studentId: string }) {
  const { can, me } = useSession();
  const q = useApi<Note[]>(`/students/${studentId}/notes`);
  const [text, setText] = React.useState("");
  const [cat, setCat] = React.useState("genel");
  const [busy, setBusy] = React.useState(false);
  const [del, setDel] = React.useState<Note | null>(null);

  const add = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(`/students/${studentId}/notes`, { method: "POST", body: { note: text, category: cat } });
      setText("");
      toast.success("Not eklendi.");
      q.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Eklenemedi.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!del) return;
    try {
      await api(`/students/${studentId}/notes/${del.id}`, { method: "DELETE" });
      toast.success("Not silindi.");
      setDel(null);
      q.reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Silinemedi.");
    }
  };

  if (me?.role === "branch") return <EmptyState title="Rehberlik notları bu rol için görünmez" />;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {can("guidance.edit") && (
        <Card className="lg:order-2">
          <CardHeader><CardTitle>Yeni not</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Kategori">
              {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Görüşme gözlemi, çalışma planı, takip edilecek konu…" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add(); }} />
            <p className="text-xs text-muted">Not yazarken tanı veya psikolojik değerlendirme ifadelerinden kaçının. Kaydetmek için Ctrl+Enter.</p>
            <Button className="w-full" loading={busy} disabled={!text.trim()} onClick={add}>Notu kaydet</Button>
          </CardContent>
        </Card>
      )}
      <div className={can("guidance.edit") ? "lg:col-span-2" : "lg:col-span-3"}>
        {q.loading ? (
          <div className="space-y-2"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
        ) : q.error ? (
          <ErrorState message={q.error.message} onRetry={q.reload} />
        ) : !q.data?.length ? (
          <EmptyState icon={NotebookPen} title="Henüz rehberlik notu yok" />
        ) : (
          <ol className="relative space-y-3 border-l border-border pl-5">
            {q.data.map((n) => (
              <li key={n.id} className="relative">
                <span className="absolute -left-[25px] top-4 size-2.5 rounded-full border-2 border-surface bg-primary" />
                <Card className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <Badge tone="neutral">{CATS[n.category] ?? n.category}</Badge>
                      <span>{n.author ?? "Bilinmiyor"}</span>
                      <span>{fmtDate(n.created_at)}</span>
                    </div>
                    {can("guidance.edit") && (n.author_id === me?.id || me?.scope === "all") && (
                      <Button size="icon-sm" variant="ghost" aria-label="Notu sil" onClick={() => setDel(n)}><Trash2 className="size-4" /></Button>
                    )}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{n.note}</p>
                </Card>
              </li>
            ))}
          </ol>
        )}
      </div>
      <ConfirmDialog open={!!del} onOpenChange={(v) => !v && setDel(null)} title="Not silinsin mi?" description="Bu işlem denetim kaydına yazılır ve geri alınamaz." danger confirmText="Sil" onConfirm={remove} />
    </div>
  );
}
