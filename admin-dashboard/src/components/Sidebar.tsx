"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bell,
  FileSpreadsheet,
  LogOut,
  QrCode,
  Receipt,
  Route,
  ShoppingCart,
  Users,
} from "lucide-react";
import { RouteForceLogo } from "@/components/RouteForceLogo";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

const navItems = [
  { href: "/", perm: "live_map", label: "Live Monitor", icon: Activity },
  { href: "/dealers", perm: "dealers", label: "Dealers & QR", icon: QrCode },
  { href: "/beats", perm: "beats", label: "Beat Plans", icon: Route },
  { href: "/orders", perm: "orders", label: "Orders & Catalog", icon: ShoppingCart },
  { href: "/expenses", perm: "expenses", label: "Expenses & Leaves", icon: Receipt },
  { href: "/reps", perm: "reps", label: "Sales Reps", icon: Users },
  { href: "/reports", perm: "reports", label: "Reports & Att.", icon: FileSpreadsheet },
];

export function Sidebar() {
  const pathname = usePathname();
  const isRepApp = pathname === "/rep" || pathname?.startsWith("/rep/");

  const [pinResetCount, setPinResetCount] = useState(0);
  const [pendingRepCount, setPendingRepCount] = useState(0);
  const [pendingDealerCount, setPendingDealerCount] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [permissions, setPermissions] = useState<string[]>([]);

  const loadNotifications = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    const admin = role === "admin";
    setIsAdmin(admin);

    try {
      const savedPerms = localStorage.getItem("fieldtrack_dashboard_permissions");
      setPermissions(savedPerms ? (JSON.parse(savedPerms) as string[]) : []);
    } catch {
      setPermissions([]);
    }

    if (!admin || !isSupabaseConfigured) {
      setPinResetCount(0);
      setPendingRepCount(0);
      setPendingDealerCount(0);
      return;
    }

    const [repsRes, dealersRes] = await Promise.all([
      supabase.from("reps").select("id, is_active, pin_reset_requested"),
      supabase.from("dealers").select("id, approval_status"),
    ]);

    if (repsRes.data) {
      setPinResetCount(
        repsRes.data.filter((r) => r.pin_reset_requested === true).length
      );
      setPendingRepCount(
        repsRes.data.filter((r) => r.is_active === false).length
      );
    }
    if (dealersRes.data) {
      setPendingDealerCount(
        dealersRes.data.filter((d) => d.approval_status === "pending").length
      );
    }
  }, []);

  useEffect(() => {
    if (isRepApp) return;
    loadNotifications();

    if (!isSupabaseConfigured) return;
    const channel = supabase
      .channel("sidebar-rep-alerts")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "reps" },
        () => loadNotifications()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dealers" },
        () => loadNotifications()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isRepApp, loadNotifications]);

  if (isRepApp) {
    return null;
  }

  const repAlerts = pinResetCount + pendingRepCount;
  const totalAlerts = repAlerts + pendingDealerCount;

  const visibleNavItems = isAdmin
    ? navItems
    : navItems.filter(
        (item) => permissions.length === 0 || permissions.includes(item.perm)
      );

  return (
    <aside className="no-print w-full md:w-64 md:sticky md:top-0 md:h-screen bg-slate-900 text-white flex flex-col shrink-0 z-30">
      <div className="p-5 border-b border-slate-800 flex items-center gap-3">
        <RouteForceLogo size={38} />
        <div>
          <h1 className="font-bold text-base leading-tight">RouteForce</h1>
          <p className="text-[11px] text-amber-400 font-medium">
            Techsas International (Pvt) Ltd
          </p>
        </div>
      </div>

      {/* Persistent Admin Alert Box until resolved */}
      {isAdmin && totalAlerts > 0 && (
        <div className="mx-3 mt-3 p-3 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
            <Bell className="w-4 h-4 animate-bounce shrink-0" />
            <span>{totalAlerts} Action Required!</span>
          </div>
          <div className="text-[11px] space-y-0.5 text-amber-100">
            {pinResetCount > 0 && (
              <Link href="/reps" className="block hover:underline">
                • {pinResetCount} Forgot PIN request(s)
              </Link>
            )}
            {pendingRepCount > 0 && (
              <Link href="/reps" className="block hover:underline">
                • {pendingRepCount} Pending Rep approval(s)
              </Link>
            )}
            {pendingDealerCount > 0 && (
              <Link href="/dealers" className="block hover:underline">
                • {pendingDealerCount} Pending Dealer(s)
              </Link>
            )}
          </div>
        </div>
      )}

      <nav className="p-3 flex md:flex-col gap-1 overflow-x-auto">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          const badgeCount =
            item.href === "/reps" && isAdmin
              ? repAlerts
              : item.href === "/dealers" && isAdmin
              ? pendingDealerCount
              : 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  : "text-slate-300 hover:bg-slate-800/80 hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {badgeCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold">
                  {badgeCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="hidden md:flex mt-auto p-4 border-t border-slate-800 items-center justify-between text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>Realtime Ready</span>
        </div>
        <button
          onClick={async () => {
            await fetch("/api/admin-auth", { method: "DELETE" });
            window.location.reload();
          }}
          className="inline-flex items-center gap-1 text-slate-400 hover:text-white"
          title="Lock Dashboard"
        >
          <LogOut className="w-3.5 h-3.5" />
          Lock
        </button>
      </div>
    </aside>
  );
}
