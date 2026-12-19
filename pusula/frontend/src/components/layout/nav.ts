import {
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  FileStack,
  FileText,
  History,
  LayoutDashboard,
  MessagesSquare,
  Settings,
  Upload,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; perm?: string; anyPerm?: string[] };

export const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Genel",
    items: [
      { href: "/", label: "Genel bakış", icon: LayoutDashboard, perm: "students.view" },
      { href: "/ogrenciler", label: "Öğrenciler", icon: Users, perm: "students.view" },
      { href: "/sinavlar", label: "Sınavlar", icon: FileStack, perm: "students.view" },
      { href: "/brans", label: "Branş analizi", icon: BookOpenCheck, perm: "branch.view" },
    ],
  },
  {
    section: "Takip",
    items: [
      { href: "/uyarilar", label: "Erken uyarılar", icon: AlertTriangle, perm: "alerts.manage" },
      { href: "/rehberlik", label: "Rehberlik ve görüşmeler", icon: MessagesSquare, perm: "guidance.edit" },
      { href: "/raporlar", label: "Raporlar", icon: FileText, perm: "reports.create" },
    ],
  },
  {
    section: "Veri",
    items: [
      { href: "/yukle", label: "Sınav yükle", icon: Upload, perm: "imports.manage" },
      { href: "/aktarimlar", label: "Aktarım geçmişi", icon: History, perm: "imports.manage" },
      { href: "/karsilastir", label: "Sınav karşılaştırma", icon: BarChart3, perm: "students.view" },
      { href: "/ayarlar", label: "Ayarlar", icon: Settings, anyPerm: ["settings.manage", "org.manage", "users.manage", "audit.view", "backup.manage"] },
    ],
  },
];
