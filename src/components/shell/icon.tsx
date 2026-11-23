import {
  BarChart3,
  Building2,
  CircleDot,
  CreditCard,
  FileText,
  FolderKanban,
  History,
  LayoutDashboard,
  Package,
  Plug,
  Receipt,
  Settings,
  ShieldCheck,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

/** Icons by the kebab-case name stored on resources.icon (listed so only these ship). Add new names here. */
const ICONS: Record<string, LucideIcon> = {
  "bar-chart-3": BarChart3,
  "building-2": Building2,
  "credit-card": CreditCard,
  "file-text": FileText,
  "folder-kanban": FolderKanban,
  history: History,
  "layout-dashboard": LayoutDashboard,
  package: Package,
  plug: Plug,
  receipt: Receipt,
  settings: Settings,
  "shield-check": ShieldCheck,
  truck: Truck,
  users: Users,
  wallet: Wallet,
};

export function DynamicIcon({ icon, ...props }: { icon: string | null } & LucideProps) {
  const Icon = (icon && ICONS[icon]) || CircleDot;
  return <Icon aria-hidden="true" {...props} />;
}
