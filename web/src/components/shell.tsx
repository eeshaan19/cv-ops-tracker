"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Boxes,
  Building2,
  Database,
  FileBarChart,
  GaugeCircle,
  HardDrive,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Sun,
  Package,
  RefreshCcw,
  Rocket,
  ScrollText,
  Users,
} from "lucide-react";
import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { ROLE_LABEL } from "@/lib/constants";
import { signOutAction } from "@/app/(app)/actions";
import { setThemePref, useThemePref, type ThemePref } from "@/lib/theme";
import { cx, ToastProvider } from "./ui";

type NavItem = { href: string; label: string; icon: typeof Boxes; badge?: "retraining" };
// Grouped by the question people come with: what is live, what is being retrained, what data we have.
const NAV: { title?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Overview", icon: LayoutDashboard }] },
  {
    title: "Models",
    items: [
      { href: "/companies", label: "Companies", icon: Building2 },
      { href: "/models", label: "Model Registry", icon: Boxes },
      { href: "/deployments", label: "Deployments", icon: Rocket },
      { href: "/performance", label: "Performance", icon: GaugeCircle },
    ],
  },
  {
    title: "Retraining",
    items: [
      { href: "/retraining", label: "Requests & Cycles", icon: RefreshCcw, badge: "retraining" },
      { href: "/lifecycle", label: "History", icon: History },
    ],
  },
  {
    title: "Data",
    items: [
      { href: "/datasets", label: "Datasets & Images", icon: Database },
      { href: "/skus", label: "SKU Coverage", icon: Package },
      { href: "/reports", label: "Reports & Exports", icon: FileBarChart },
    ],
  },
];

const THEMES: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Match system", icon: Monitor },
];

function ThemeSwitch() {
  const pref = useThemePref();
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-md border border-line bg-surface p-0.5">
      {THEMES.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={pref === o.value}
          title={o.label}
          onClick={() => setThemePref(o.value)}
          className={cx(
            "flex flex-1 items-center justify-center gap-1 rounded px-1.5 py-1 text-[11px]",
            pref === o.value ? "bg-sunken font-medium text-ink" : "text-ink-3 hover:text-ink",
          )}
        >
          <o.icon size={13} /> {o.value === "system" ? "Auto" : o.label}
        </button>
      ))}
    </div>
  );
}

function NavLink({ item, active, pending, onClick }: { item: NavItem; active: boolean; pending: number; onClick: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cx(
        "flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13.5px] transition-colors",
        active ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:bg-sunken hover:text-ink",
      )}
    >
      <item.icon size={16} strokeWidth={1.8} />
      <span className="flex-1">{item.label}</span>
      {item.badge && pending > 0 && <span className="rounded bg-warn-soft px-1.5 text-[11px] font-semibold text-warn">{pending}</span>}
    </Link>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { me, db, sample } = useStore();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const pending = db.requests.filter((r) => r.status === "open").length + db.cycles.filter((c) => c.status === "proposed").length;

  const isActive = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const admin: NavItem[] = [
    ...(can(me, "record.write") ? [{ href: "/weights", label: "Blob weights", icon: HardDrive }] : []),
    ...(can(me, "users.manage") ? [{ href: "/users", label: "Users & Access", icon: Users }] : []),
    ...(can(me, "record.write") ? [{ href: "/audit", label: "Audit log", icon: ScrollText }] : []),
  ];

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-4 pb-4 pt-4">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-ink text-[11px] font-bold text-on-ink">CV</div>
        <div>
          <div className="text-[13px] font-semibold leading-tight">CV Ops Tracker</div>
          <div className="text-[11px] text-ink-3">Model lifecycle</div>
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-2 pb-3">
        {[...NAV, ...(admin.length ? [{ title: "Admin", items: admin }] : [])].map((g, gi) => (
          <div key={gi} className="space-y-0.5">
            {g.title && <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">{g.title}</div>}
            {g.items.map((n) => (
              <NavLink key={n.href} item={n} active={isActive(n.href)} pending={pending} onClick={() => setOpen(false)} />
            ))}
          </div>
        ))}
      </div>
      <div className="space-y-2.5 border-t border-line p-3">
        <ThemeSwitch />
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-sunken text-[11px] font-semibold text-ink-2">
            {me.name.split(" ").map((p) => p[0]).join("")}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium">{me.name}</div>
            <div className="truncate text-[11px] text-ink-3">{ROLE_LABEL[me.role]}</div>
          </div>
          <form action={signOutAction}>
            <button type="submit" title="Sign out" aria-label="Sign out" className="rounded p-1.5 text-ink-3 hover:bg-sunken hover:text-ink">
              <LogOut size={15} />
            </button>
          </form>
        </div>
      </div>
    </nav>
  );

  return (
    <ToastProvider>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-[232px] shrink-0 border-r border-line bg-head lg:block">{nav}</aside>
        {open && (
          <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setOpen(false)}>
            <aside className="h-full w-[260px] bg-head" onClick={(e) => e.stopPropagation()}>
              {nav}
            </aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            className={cx(
              "sticky top-0 z-30 flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-1.5 text-[12px]",
              sample ? "border-warn-line bg-sample text-warn-ink" : "border-line bg-surface/95 text-ink-2 backdrop-blur",
            )}
          >
            <button className="rounded p-1 hover:bg-sunken lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu size={16} />
            </button>
            {sample && (
              <>
                <span className="font-semibold">SAMPLE DATA</span>
                <span className="hidden sm:inline">Fictional companies and numbers. Emails are printed to the server console, not sent.</span>
              </>
            )}
            <span className="ml-auto hidden sm:inline">
              Signed in as {me.email} · {ROLE_LABEL[me.role]}
            </span>
          </div>
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}

