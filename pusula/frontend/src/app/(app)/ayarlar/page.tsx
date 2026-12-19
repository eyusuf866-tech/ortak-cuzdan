"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/layout/app-shell";
import { EmptyState } from "@/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSession } from "@/lib/session";
import { AuditTab } from "./audit-tab";
import { BackupTab } from "./backup-tab";
import { OrgTab } from "./org-tab";
import { SystemTab } from "./system-tab";
import { UsersTab } from "./users-tab";

const TABS = [
  { id: "kurum", label: "Kurum ve sistem", perm: ["settings.manage"] },
  { id: "yapi", label: "Merkez, yıl ve sınıflar", perm: ["org.manage", "settings.manage"] },
  { id: "kullanicilar", label: "Kullanıcılar ve roller", perm: ["users.manage"] },
  { id: "yedek", label: "Yedekleme", perm: ["backup.manage"] },
  { id: "gecmis", label: "İşlem geçmişi", perm: ["audit.view"] },
];

export default function SettingsPage() {
  const { can } = useSession();
  const router = useRouter();
  const sp = useSearchParams();
  const tabs = TABS.filter((t) => t.perm.some(can));
  if (!tabs.length) return <EmptyState title="Ayarları görme yetkiniz yok" />;
  const tab = tabs.find((t) => t.id === sp.get("tab"))?.id ?? tabs[0].id;
  return (
    <div>
      <PageHeader title="Ayarlar" description="Kurum bilgileri, yapı tanımları, kullanıcılar, uyarı eşikleri, yedekleme ve işlem geçmişi." />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/ayarlar?tab=${v}`)}>
        <TabsList>{tabs.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}</TabsList>
        <TabsContent value="kurum"><SystemTab /></TabsContent>
        <TabsContent value="yapi"><OrgTab /></TabsContent>
        <TabsContent value="kullanicilar"><UsersTab /></TabsContent>
        <TabsContent value="yedek"><BackupTab /></TabsContent>
        <TabsContent value="gecmis"><AuditTab /></TabsContent>
      </Tabs>
    </div>
  );
}
