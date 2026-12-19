"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, Download, ExternalLink, Filter } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { AttendanceRecord, Dealer, Rep, ScanRecord } from "@/lib/types";

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export default function ReportsPage() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const [repFilter, setRepFilter] = useState("");
  const [dealerFilter, setDealerFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [alertsOnly, setAlertsOnly] = useState(false);

  const loadAll = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin");

    if (!isSupabaseConfigured) return;

    let query = supabase
      .from("scans")
      .select(
        "*, reps(id, full_name, employee_code, phone), dealers(id, dealer_code, shop_name, owner_name, address)"
      )
      .order("scanned_at", { ascending: false })
      .limit(300);

    if (repFilter) query = query.eq("rep_id", repFilter);
    if (dealerFilter) query = query.eq("dealer_id", dealerFilter);
    if (dateFilter) {
      query = query
        .gte("scanned_at", `${dateFilter}T00:00:00.000Z`)
        .lte("scanned_at", `${dateFilter}T23:59:59.999Z`);
    }

    const [scansRes, repsRes, dealersRes, attRes] = await Promise.all([
      query,
      supabase.from("reps").select("*").order("full_name"),
      supabase.from("dealers").select("*").order("shop_name"),
      supabase
        .from("attendance")
        .select("*, reps(id, full_name, employee_code)")
        .order("recorded_at", { ascending: false })
        .limit(50),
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
    if (attRes.data) setAttendance(attRes.data as AttendanceRecord[]);
  }, [repFilter, dealerFilter, dateFilter, alertsOnly]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Compute duration between each check_in and its corresponding check_out
  const durationByScanId = useMemo(() => {
    const map: Record<string, string> = {};
    const chrono = [...scans].sort(
      (a, b) =>
        new Date(a.scanned_at).getTime() - new Date(b.scanned_at).getTime()
    );
    const openCheckIn: Record<string, ScanRecord> = {};

    for (const s of chrono) {
      const key = `${s.rep_id}:${s.dealer_id}`;
      if (s.check_type === "check_in") {
        openCheckIn[key] = s;
      } else if (s.check_type === "check_out" && openCheckIn[key]) {
        const start = new Date(openCheckIn[key].scanned_at).getTime();
        const end = new Date(s.scanned_at).getTime();
        map[s.id] = formatDuration(end - start);
        delete openCheckIn[key];
      }
    }
    return map;
  }, [scans]);

  const exportCsv = () => {
    const headers = [
      "Date",
      "Time",
      "Rep",
      "Dealer",
      "Check Type",
      "Visit Duration",
      "Distance (m)",
      "Within Geofence",
      "Mock GPS",
      "Notes / Checklist",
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
        durationByScanId[s.id] ?? "",
        s.distance_m ?? "",
        s.is_within_geofence ? "Yes" : "No",
        s.is_mock_location ? "YES" : "No",
        s.notes ?? "",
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
          <h2 className="text-2xl font-bold text-slate-900">
            Scan & Attendance Reports
          </h2>
          <p className="text-sm text-slate-500">
            Visit durations, checklists/notes, daily attendance & GPS alerts
          </p>
        </div>

        {isAdmin && (
          <button
            onClick={exportCsv}
            disabled={scans.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Download CSV
          </button>
        )}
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
                <th className="px-4 py-3">Type / Duration</th>
                <th className="px-4 py-3">Checklist / Notes</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Map</th>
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
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="font-medium capitalize">
                      {s.check_type.replace("_", " ")}
                    </span>
                    {durationByScanId[s.id] && (
                      <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
                        <Clock className="w-3 h-3" />
                        {durationByScanId[s.id]}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 max-w-[200px]">
                    {s.notes ?? "-"}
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
                    colSpan={7}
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

      {/* Daily Attendance Log */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <h3 className="font-semibold text-slate-900 text-sm">
            Daily Attendance (Start Day / End Day)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Date & Time</th>
                <th className="px-4 py-3">Rep</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Map</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attendance.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {new Date(a.recorded_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {a.reps?.full_name ?? "-"} ({a.reps?.employee_code ?? "-"})
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                        a.action === "start_day"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-200 text-slate-800"
                      }`}
                    >
                      {a.action === "start_day" ? "Started Day" : "Ended Day"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {a.latitude != null && a.longitude != null ? (
                      <a
                        href={`https://www.google.com/maps?q=${a.latitude},${a.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline text-xs"
                      >
                        Map <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      "-"
                    )}
                  </td>
                </tr>
              ))}
              {attendance.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-6 text-center text-xs text-slate-500"
                  >
                    No attendance records yet.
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
