"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  MapPin,
  RefreshCw,
  Store,
  Users,
} from "lucide-react";
import { LiveMap } from "@/components/LiveMap";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Dealer, RepLocation, ScanRecord } from "@/lib/types";

export default function LiveMonitorPage() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [repLocations, setRepLocations] = useState<RepLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [livePulse, setLivePulse] = useState(false);

  const fetchData = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    const [scansRes, dealersRes, locsRes] = await Promise.all([
      supabase
        .from("scans")
        .select(
          "*, reps(id, full_name, employee_code, phone), dealers(id, dealer_code, shop_name, owner_name, address)"
        )
        .order("scanned_at", { ascending: false })
        .limit(50),
      supabase.from("dealers").select("*").eq("is_active", true),
      supabase
        .from("rep_locations")
        .select("*, reps(id, full_name, employee_code, phone)"),
    ]);

    if (scansRes.data) setScans(scansRes.data as ScanRecord[]);
    if (dealersRes.data) setDealers(dealersRes.data as Dealer[]);
    if (locsRes.data) setRepLocations(locsRes.data as RepLocation[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();

    if (!isSupabaseConfigured) return;

    const channel = supabase
      .channel("live-monitor-channel")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "scans" },
        () => {
          setLivePulse(true);
          fetchData();
          setTimeout(() => setLivePulse(false), 2000);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rep_locations" },
        () => {
          fetchData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchData]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayScans = scans.filter((s) => s.scanned_at.startsWith(todayStr));
  const activeRepsToday = new Set(todayScans.map((s) => s.rep_id)).size;
  const alertCount = todayScans.filter(
    (s) => !s.is_within_geofence || s.is_mock_location
  ).length;

  const exportCsv = () => {
    const headers = [
      "Date & Time",
      "Rep Name",
      "Rep Code",
      "Shop Name",
      "Dealer Code",
      "Check Type",
      "Distance (m)",
      "Within Geofence",
      "Mock GPS",
      "Latitude",
      "Longitude",
    ];
    const rows = scans.map((s) => [
      new Date(s.scanned_at).toLocaleString(),
      s.reps?.full_name ?? "",
      s.reps?.employee_code ?? "",
      s.dealers?.shop_name ?? "",
      s.dealers?.dealer_code ?? "",
      s.check_type,
      s.distance_m ?? "",
      s.is_within_geofence ? "Yes" : "No",
      s.is_mock_location ? "YES (FAKE)" : "No",
      s.latitude,
      s.longitude,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sales-scans-${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl font-bold text-slate-900">Live Monitor</h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${
                livePulse
                  ? "bg-emerald-500 text-white"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
              LIVE
            </span>
          </div>
          <p className="text-sm text-slate-500">
            Real-time QR shop check-ins, dealer names, timestamps & GPS locations
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium hover:bg-slate-50"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={exportCsv}
            disabled={scans.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>
      </div>

      {!isSupabaseConfigured && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          <strong>Setup Required:</strong> Copy{" "}
          <code>.env.local.example</code> to <code>.env.local</code> and add
          your Supabase URL & Anon Key, then run <code>supabase/schema.sql</code>{" "}
          in Supabase SQL Editor.
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 text-sm">
            <span>Scans Today</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold mt-2">{todayScans.length}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 text-sm">
            <span>Active Reps Today</span>
            <Users className="w-4 h-4 text-blue-500" />
          </div>
          <p className="text-2xl font-bold mt-2">{activeRepsToday}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 text-sm">
            <span>Registered Dealers</span>
            <Store className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="text-2xl font-bold mt-2">{dealers.length}</p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between text-slate-500 text-sm">
            <span>Alerts (Out of Range / Mock)</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <p className="text-2xl font-bold mt-2 text-rose-600">{alertCount}</p>
        </div>
      </div>

      {/* Live Map */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-emerald-600" />
            Live Field Map
          </h3>
          <span className="text-xs text-slate-500">
            Showing {repLocations.length} live reps & {dealers.length} shops
          </span>
        </div>
        <LiveMap
          dealers={dealers}
          repLocations={repLocations}
          recentScans={scans}
        />
      </div>

      {/* Live Activity Feed */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600" />
            Live QR Scan Feed
          </h3>
          <span className="text-xs text-slate-500">
            Latest {scans.length} scans
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading live feed...
          </div>
        ) : scans.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No QR scans recorded yet. Once a rep scans a shop QR code, it will
            appear here in real time.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Date & Time</th>
                  <th className="px-4 py-3">Sales Rep</th>
                  <th className="px-4 py-3">Dealer / Shop</th>
                  <th className="px-4 py-3">Distance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">GPS Map</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scans.map((scan) => (
                  <tr key={scan.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-900">
                        {new Date(scan.scanned_at).toLocaleTimeString()}
                      </div>
                      <div className="text-xs text-slate-500">
                        {new Date(scan.scanned_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">
                        {scan.reps?.full_name ?? "Unknown Rep"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {scan.reps?.employee_code}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">
                        {scan.dealers?.shop_name ?? "Unknown Shop"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {scan.dealers?.dealer_code} •{" "}
                        {scan.dealers?.owner_name ?? ""}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {scan.distance_m != null
                        ? `${Math.round(scan.distance_m)} m`
                        : "N/A"}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {scan.is_mock_location ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800">
                          Mock GPS Alert
                        </span>
                      ) : scan.is_within_geofence ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                          Verified ({scan.check_type.replace("_", " ")})
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                          Out of Range
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <a
                        href={`https://www.google.com/maps?q=${scan.latitude},${scan.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline text-xs font-medium"
                      >
                        View Map <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
