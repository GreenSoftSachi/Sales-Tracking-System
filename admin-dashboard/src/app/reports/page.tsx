"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, Filter } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Dealer, Rep, ScanRecord } from "@/lib/types";

export default function ReportsPage() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);

  const [repFilter, setRepFilter] = useState("");
  const [dealerFilter, setDealerFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [alertsOnly, setAlertsOnly] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isSupabaseConfigured) return;

    let query = supabase
      .from("scans")
      .select(
        "*, reps(id, full_name, employee_code, phone), dealers(id, dealer_code, shop_name, owner_name, address)"
      )
      .order("scanned_at", { ascending: false })
      .limit(200);

    if (repFilter) query = query.eq("rep_id", repFilter);
    if (dealerFilter) query = query.eq("dealer_id", dealerFilter);
    if (dateFilter) {
      query = query
        .gte("scanned_at", `${dateFilter}T00:00:00.000Z`)
        .lte("scanned_at", `${dateFilter}T23:59:59.999Z`);
    }

    const [scansRes, repsRes, dealersRes] = await Promise.all([
      query,
      supabase.from("reps").select("*").order("full_name"),
      supabase.from("dealers").select("*").order("shop_name"),
    ]);

    if (scansRes.data) {
      const list = scansRes.data as ScanRecord[];
      setScans(
        alertsOnly
          ? list.filter((s) => !s.is_within_geofence || s.is_mock_location)
          : list
      );
    }
    if (repsRes.data) setReps(repsRes.data as Rep[]);
    if (dealersRes.data) setDealers(dealersRes.data as Dealer[]);
  }, [repFilter, dealerFilter, dateFilter, alertsOnly]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const exportCsv = () => {
    const headers = [
      "Date",
      "Time",
      "Rep",
      "Dealer",
      "Check Type",
      "Distance (m)",
      "Within Geofence",
      "Mock GPS",
      "Latitude",
      "Longitude",
    ];
    const rows = scans.map((s) => {
      const d = new Date(s.scanned_at);
      return [
        d.toLocaleDateString(),
        d.toLocaleTimeString(),
        s.reps?.full_name ?? "",
        s.dealers?.shop_name ?? "",
        s.check_type,
        s.distance_m ?? "",
        s.is_within_geofence ? "Yes" : "No",
        s.is_mock_location ? "YES" : "No",
        s.latitude,
        s.longitude,
      ];
    });
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `scan-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Scan Reports</h2>
          <p className="text-sm text-slate-500">
            Filter visit history by date, rep, dealer, or GPS alerts
          </p>
        </div>

        <button
          onClick={exportCsv}
          disabled={scans.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          Download CSV
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-end gap-3">
        <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700 mr-2">
          <Filter className="w-4 h-4" /> Filters:
        </div>

        <div>
          <label className="block text-xs text-slate-500 mb-1">Date</label>
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm"
          />
        </div>

        <div>
          <label className="block text-xs text-slate-500 mb-1">Sales Rep</label>
          <select
            value={repFilter}
            onChange={(e) => setRepFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm"
          >
            <option value="">All Reps</option>
            {reps.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-slate-500 mb-1">Dealer</label>
          <select
            value={dealerFilter}
            onChange={(e) => setDealerFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm"
          >
            <option value="">All Dealers</option>
            {dealers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shop_name}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700 pb-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={alertsOnly}
            onChange={(e) => setAlertsOnly(e.target.checked)}
            className="rounded border-slate-300"
          />
          Alerts Only
        </label>
      </div>

      {/* Results Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Date & Time</th>
                <th className="px-4 py-3">Rep</th>
                <th className="px-4 py-3">Dealer / Shop</th>
                <th className="px-4 py-3">Distance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Location</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scans.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 whitespace-nowrap">
                    {new Date(s.scanned_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {s.reps?.full_name ?? "-"}
                  </td>
                  <td className="px-4 py-3">{s.dealers?.shop_name ?? "-"}</td>
                  <td className="px-4 py-3">
                    {s.distance_m != null ? `${Math.round(s.distance_m)} m` : "-"}
                  </td>
                  <td className="px-4 py-3">
                    {s.is_mock_location
                      ? "Mock GPS"
                      : s.is_within_geofence
                      ? "Verified"
                      : "Out of Range"}
                  </td>
                  <td className="px-4 py-3">
                    <a
                      href={`https://www.google.com/maps?q=${s.latitude},${s.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-600 hover:underline text-xs"
                    >
                      Map <ExternalLink className="w-3 h-3" />
                    </a>
                  </td>
                </tr>
              ))}
              {scans.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No matching scans found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
