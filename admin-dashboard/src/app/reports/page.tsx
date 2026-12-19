"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, Download, ExternalLink, Filter, Pencil, Trash2 } from "lucide-react";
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

interface PairedVisit {
  id: string;
  checkInScan: ScanRecord;
  checkOutScan?: ScanRecord;
  durationText?: string;
}

export default function ReportsPage() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const [repFilter, setRepFilter] = useState("");
  const [dealerFilter, setDealerFilter] = useState("");
  const [dateFilter, setDateFilter] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [alertsOnly, setAlertsOnly] = useState(false);

  const loadAll = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin");

    if (!isSupabaseConfigured) return;

    let scanQuery = supabase
      .from("scans")
      .select(
        "*, reps(id, full_name, employee_code, phone), dealers(id, dealer_code, shop_name, owner_name, address)"
      )
      .order("scanned_at", { ascending: true })
      .limit(500);

    let attQuery = supabase
      .from("attendance")
      .select("*, reps(id, full_name, employee_code)")
      .order("recorded_at", { ascending: false })
      .limit(100);

    if (repFilter) {
      scanQuery = scanQuery.eq("rep_id", repFilter);
      attQuery = attQuery.eq("rep_id", repFilter);
    }
    if (dealerFilter) {
      scanQuery = scanQuery.eq("dealer_id", dealerFilter);
    }
    if (dateFilter) {
      scanQuery = scanQuery
        .gte("scanned_at", `${dateFilter}T00:00:00.000Z`)
        .lte("scanned_at", `${dateFilter}T23:59:59.999Z`);
      attQuery = attQuery
        .gte("recorded_at", `${dateFilter}T00:00:00.000Z`)
        .lte("recorded_at", `${dateFilter}T23:59:59.999Z`);
    }

    const [scansRes, repsRes, dealersRes, attRes] = await Promise.all([
      scanQuery,
      supabase.from("reps").select("*").order("full_name"),
      supabase.from("dealers").select("*").order("shop_name"),
      attQuery,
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

  // Pair Check-In & Check-Out into ONE row (Check-In -> Check-Out • Duration)
  const pairedVisits = useMemo(() => {
    const visits: PairedVisit[] = [];
    const openMap: Record<string, PairedVisit> = {};

    for (const s of scans) {
      const key = `${s.rep_id}:${s.dealer_id}`;
      if (s.check_type === "check_in") {
        const v: PairedVisit = { id: s.id, checkInScan: s };
        openMap[key] = v;
        visits.push(v);
      } else if (s.check_type === "check_out") {
        if (openMap[key]) {
          const start = new Date(openMap[key].checkInScan.scanned_at).getTime();
          const end = new Date(s.scanned_at).getTime();
          openMap[key].checkOutScan = s;
          openMap[key].durationText = formatDuration(end - start);
          delete openMap[key];
        } else {
          visits.push({ id: s.id, checkInScan: s });
        }
      }
    }

    return visits.reverse();
  }, [scans]);

  const handleEditVisitNotes = async (visit: PairedVisit) => {
    const updated = window.prompt(
      `Edit notes for ${visit.checkInScan.dealers?.shop_name ?? "Shop"}:`,
      visit.checkInScan.notes ?? ""
    );
    if (updated === null) return;
    await supabase
      .from("scans")
      .update({ notes: updated.trim() || null })
      .eq("id", visit.checkInScan.id);
    loadAll();
  };

  const handleDeleteVisit = async (visit: PairedVisit) => {
    if (
      !window.confirm(
        `Delete visit at ${visit.checkInScan.dealers?.shop_name ?? "Shop"}?`
      )
    ) {
      return;
    }
    const ids = [visit.checkInScan.id];
    if (visit.checkOutScan) ids.push(visit.checkOutScan.id);
    await supabase.from("scans").delete().in("id", ids);
    loadAll();
  };

  const exportCsv = () => {
    const headers = [
      "Date",
      "Check-In Time",
      "Check-Out Time",
      "Duration",
      "Rep",
      "Dealer",
      "Distance (m)",
      "Status",
      "Notes",
    ];
    const rows = pairedVisits.map((v) => {
      const inD = new Date(v.checkInScan.scanned_at);
      const outD = v.checkOutScan
        ? new Date(v.checkOutScan.scanned_at).toLocaleTimeString()
        : "-";
      return [
        inD.toLocaleDateString(),
        inD.toLocaleTimeString(),
        outD,
        v.durationText ?? "-",
        v.checkInScan.reps?.full_name ?? "",
        v.checkInScan.dealers?.shop_name ?? "",
        v.checkInScan.distance_m ?? "",
        v.checkInScan.is_mock_location
          ? "Mock GPS"
          : v.checkInScan.is_within_geofence
          ? "Verified"
          : "Out of Range",
        v.checkInScan.notes ?? v.checkOutScan?.notes ?? "",
      ];
    });
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `visit-report-${dateFilter || "all"}.csv`;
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
            Paired Check-In → Check-Out duration, notes & daily attendance
          </p>
        </div>

        {isAdmin && (
          <button
            onClick={exportCsv}
            disabled={pairedVisits.length === 0}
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
          <div className="flex items-center gap-1">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm"
            />
            {dateFilter && (
              <button
                onClick={() => setDateFilter("")}
                className="text-xs text-blue-600 hover:underline px-1.5"
              >
                All
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-500 mb-1">Sales Rep</label>
          <select
            value={repFilter}
            onChange={(e) => setRepFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm bg-white"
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
            className="px-3 py-1.5 border border-slate-200 rounded-lg text-sm bg-white"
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

      {/* Paired Shop Visits Table (Check-In -> Check-Out • Duration in ONE row) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Check-In → Check-Out • Duration</th>
                <th className="px-4 py-3">Rep</th>
                <th className="px-4 py-3">Dealer / Shop</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Map</th>
                {isAdmin && <th className="px-4 py-3">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pairedVisits.map((v) => {
                const s = v.checkInScan;
                const inTime = new Date(s.scanned_at).toLocaleTimeString();
                const outTime = v.checkOutScan
                  ? new Date(v.checkOutScan.scanned_at).toLocaleTimeString()
                  : "In Shop";
                return (
                  <tr key={v.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-900 flex items-center gap-2">
                        <span>
                          {inTime} → {outTime}
                        </span>
                        {v.durationText && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
                            <Clock className="w-3 h-3" />
                            {v.durationText}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {new Date(s.scanned_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {s.reps?.full_name ?? "-"}
                    </td>
                    <td className="px-4 py-3">{s.dealers?.shop_name ?? "-"}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-[200px]">
                      {s.notes ?? v.checkOutScan?.notes ?? "-"}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">
                      {s.is_mock_location ? (
                        <span className="text-rose-600">Mock GPS</span>
                      ) : s.is_within_geofence ? (
                        <span className="text-emerald-700">Verified</span>
                      ) : (
                        <span className="text-amber-700">Out of Range</span>
                      )}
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
                    {isAdmin && (
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleEditVisitNotes(v)}
                            className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
                            title="Edit Notes"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteVisit(v)}
                            className="p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50"
                            title="Delete Visit"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {pairedVisits.length === 0 && (
                <tr>
                  <td
                    colSpan={isAdmin ? 7 : 6}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No matching visits found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Daily Attendance Log (Filtered by Selected Rep & Date!) */}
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
                    No matching attendance records.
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
