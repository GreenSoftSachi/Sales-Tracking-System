"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, FileSpreadsheet, LogOut, MapPin, QrCode, Users } from "lucide-react";

const navItems = [
  { href: "/", label: "Live Monitor", icon: Activity },
  { href: "/dealers", label: "Dealers & QR", icon: QrCode },
  { href: "/reps", label: "Sales Reps", icon: Users },
  { href: "/reports", label: "Scan Reports", icon: FileSpreadsheet },
];

export function Sidebar() {
  const pathname = usePathname();

  if (pathname?.startsWith("/rep")) {
    return null;
  }

  return (
    <aside className="no-print w-full md:w-64 bg-slate-900 text-white flex flex-col shrink-0">
      <div className="p-5 border-b border-slate-800 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-emerald-500 flex items-center justify-center">
          <MapPin className="w-5 h-5 text-slate-950" />
        </div>
        <div>
          <h1 className="font-bold text-base leading-tight">FieldTrack Pro</h1>
          <p className="text-xs text-slate-400">Live Sales Rep Monitor</p>
        </div>
      </div>

      <nav className="p-3 flex md:flex-col gap-1 overflow-x-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? "bg-emerald-500 text-slate-950"
                  : "text-slate-300 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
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
