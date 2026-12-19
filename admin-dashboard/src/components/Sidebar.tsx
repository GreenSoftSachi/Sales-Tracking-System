"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bell,
  FileSpreadsheet,
  LogOut,
  MapPin,
  QrCode,
  Receipt,
  Route,
  ShoppingCart,
  Users,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

const navItems = [
  { href: "/", label: "Live Monitor", icon: Activity },
  { href: "/dealers", label: "Dealers & QR", icon: QrCode },
  { href: "/beats", label: "Beat Plans", icon: Route },
  { href: "/orders", label: "Orders & Catalog", icon: ShoppingCart },
  { href: "/expenses", label: "Expenses & Leaves", icon: Receipt },
  { href: "/reps", label: "Sales Reps", icon: Users },
  { href: "/reports", label: "Reports & Att.", icon: FileSpreadsheet },
];

export function Sidebar() {
  const pathname = usePathname();
  const [alertCount, setAlertCount] = useState(0);
  const [pinResetCount, setPinResetCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);

  const loadNotifications = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin");
    if (role !== "admin" || !isSupabaseConfigured) {
      setAlertCount(0);
      setPinResetCount(0);
      setPendingCount(0);
      return;
    }

    const { data } = await supabase
      .from("reps")
      .select("id, is_active, pin_reset_requested");

    if (data) {
      const resets = data.filter((r) => r.pin_reset_requested === true).length;
      const pendings = data.filter((r) => r.is_active === false).length;
      setPinResetCount(resets);
      setPendingCount(pendings);
      setAlertCount(resets + pendings);
    }
  }, []);

  const isRepApp = pathname === "/rep" || pathname?.startsWith("/rep/");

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
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isRepApp, loadNotifications]);

  if (isRepApp) {
    return null;
  }

  return (
    <aside className="no-print w-full md:w-64 md:sticky md:top-0 md:h-screen bg-slate-900 text-white flex flex-col shrink-0 z-30">
      <div className="p-5 border-b border-slate-800 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-emerald-500 flex items-center justify-center shrink-0">
          <MapPin className="w-5 h-5 text-slate-950" />
        </div>
        <div>
          <h1 className="font-bold text-base leading-tight">FieldTrack Pro</h1>
          <p className="text-xs text-slate-400">Live Sales Rep Monitor</p>
        </div>
      </div>

      {/* Persistent Admin Alert Box until resolved */}
      {isAdmin && alertCount > 0 && (
        <Link
          href="/reps"
          className="mx-3 mt-3 p-3 rounded-xl bg-amber-500/20 border border-amber-400/50 text-amber-200 hover:bg-amber-500/30 transition block"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
            <Bell className="w-4 h-4 animate-bounce shrink-0" />
            <span>{alertCount} Action Required!</span>
          </div>
          <div className="mt-1 text-[11px] space-y-0.5 text-amber-100">
            {pinResetCount > 0 && (
              <p>• {pinResetCount} Forgot PIN request(s)</p>
            )}
            {pendingCount > 0 && (
              <p>• {pendingCount} Pending Rep approval(s)</p>
            )}
          </div>
        </Link>
      )}

      <nav className="p-3 flex md:flex-col gap-1 overflow-x-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          const showBadge = item.href === "/reps" && isAdmin && alertCount > 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? "bg-emerald-500 text-slate-950"
                  : "text-slate-300 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {showBadge && (
                <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[11px] font-bold">
                  {alertCount}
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
