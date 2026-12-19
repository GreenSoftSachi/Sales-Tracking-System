"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  Store,
  Users,
} from "lucide-react";
import { getInitials, getRepColor, LiveMap } from "@/components/LiveMap";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { AttendanceRecord, BeatPlan, Dealer, Rep, RepLocation, ScanRecord } from "@/lib/types";

type TimeRange = "today" | "week" | "month" | "all";
type StatusFilter = "any" | "online" | "offline" | "arrived" | "completed" | "alerts";

export default function LiveMonitorPage() {
  const [scans, setScans] = useState<ScanRecord[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [repLocations, setRepLocations] = useState<RepLocation[]>([]);
  const [beats, setBeats] = useState<BeatPlan[]>([]);
  const [earlyAlerts, setEarlyAlerts] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [livePulse, setLivePulse] = useState(false);

  const [timeRange, setTimeRange] = useState<TimeRange>("today");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("any");
  const [searchQuery, setSearchQuery] = useState("");
  const [dropdownRepId, setDropdownRepId] = useState("");
  const [selectedRepIds, setSelectedRepIds] = useState<string[]>([]);
  const [initializedSelection, setInitializedSelection] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showUnvisited, setShowUnvisited] = useState(false);
  const [showAlerts, setShowAlerts] = useState(false);

  const fetchData = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin");

    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const [scansRes, dealersRes, repsRes, locsRes, attRes, beatsRes] = await Promise.all([
      supabase
        .from("scans")
        .select(
          "*, reps(id, full_name, employee_code, phone), dealers(id, dealer_code, shop_name, owner_name, address)"
        )
        .order("scanned_at", { ascending: false })
        .limit(300),
      supabase.from("dealers").select("*").eq("is_active", true),
      supabase.from("reps").select("*").order("full_name"),
      supabase
        .from("rep_locations")
        .select("*, reps(id, full_name, employee_code, phone)"),
      supabase
        .from("attendance")
        .select("*, reps(id, full_name, employee_code)")
        .eq("action", "end_day")
        .gte("recorded_at", `${todayIso}T00:00:00.000Z`)
        .ilike("notes", "%Early%"),
      supabase
        .from("beat_plans")
        .select("rep_id, dealer_id")
        .eq("plan_date", todayIso),
    ]);

    if (scansRes.data) setScans(scansRes.data as ScanRecord[]);
    if (dealersRes.data) setDealers(dealersRes.data as Dealer[]);
    if (repsRes.data) {
      const list = repsRes.data as Rep[];
      setReps(list);
      if (!initializedSelection && list.length > 0) {
        setSelectedRepIds(list.map((r) => r.id));
        setInitializedSelection(true);
      }
    }
    if (locsRes.data) setRepLocations(locsRes.data as RepLocation[]);
    if (attRes.data) setEarlyAlerts(attRes.data as AttendanceRecord[]);
    if (beatsRes.data) setBeats(beatsRes.data as BeatPlan[]);
    setLoading(false);
  }, [initializedSelection]);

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
        () => fetchData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchData]);

  const repColorMap = useMemo(() => {
    const map: Record<string, string> = {};
    reps.forEach((r, idx) => {
      map[r.id] = getRepColor(idx);
    });
    return map;
  }, [reps]);

  const timeFilteredScans = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();

    return scans.filter((s) => {
      const t = new Date(s.scanned_at).getTime();
      if (timeRange === "today") return t >= startOfToday;
      if (timeRange === "week") return t >= startOfToday - 6 * 86400000;
      if (timeRange === "month") return t >= startOfToday - 29 * 86400000;
      return true;
    });
  }, [scans, timeRange]);

  const locByRep = useMemo(() => {
    const m: Record<string, RepLocation> = {};
    repLocations.forEach((l) => {
      m[l.rep_id] = l;
    });
    return m;
  }, [repLocations]);

  const isRepOnline = useCallback(
    (repId: string) => {
      const loc = locByRep[repId];
      if (!loc?.is_on_duty) return false;
      const now = new Date();
      const upd = new Date(loc.updated_at);
      const sameDay =
        upd.getFullYear() === now.getFullYear() &&
        upd.getMonth() === now.getMonth() &&
        upd.getDate() === now.getDate();
      const sevenPm = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        19,
        0,
        0
      ).getTime();
      return sameDay && !(now.getTime() >= sevenPm && upd.getTime() < sevenPm);
    },
    [locByRep]
  );

  const filteredScans = useMemo(() => {
    return timeFilteredScans.filter((s) => {
      if (!selectedRepIds.includes(s.rep_id)) return false;
      if (statusFilter === "online") return isRepOnline(s.rep_id);
      if (statusFilter === "offline") return !isRepOnline(s.rep_id);
      if (statusFilter === "arrived") return s.check_type === "check_in";
      if (statusFilter === "completed") return s.check_type === "check_out";
      if (statusFilter === "alerts")
        return !s.is_within_geofence || s.is_mock_location;
      return true;
    });
  }, [timeFilteredScans, selectedRepIds, statusFilter, isRepOnline]);

  const filteredReps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reps.filter((r) => {
      if (dropdownRepId && r.id !== dropdownRepId) return false;
      if (q && !r.full_name.toLowerCase().includes(q) && !r.employee_code.toLowerCase().includes(q)) {
        return false;
      }
      if (statusFilter === "online") return isRepOnline(r.id);
      if (statusFilter === "offline") return !isRepOnline(r.id);
      return true;
    });
  }, [reps, dropdownRepId, searchQuery, statusFilter, isRepOnline]);

  const toggleRep = (id: string) => {
    setSelectedRepIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllReps = () => setSelectedRepIds(reps.map((r) => r.id));
  const clearAllReps = () => setSelectedRepIds([]);

  const scansCountByRep = useMemo(() => {
    const counts: Record<string, number> = {};
    timeFilteredScans.forEach((s) => {
      counts[s.rep_id] = (counts[s.rep_id] ?? 0) + 1;
    });
    return counts;
  }, [timeFilteredScans]);

  const lastScanByRep = useMemo(() => {
    const last: Record<string, ScanRecord> = {};
    timeFilteredScans.forEach((s) => {
      if (!last[s.rep_id]) last[s.rep_id] = s;
    });
    return last;
  }, [timeFilteredScans]);

  const kmByRep = useMemo(() => {
    const toRad = (d: number) => (d * Math.PI) / 180;
    const haversineKm = (a: ScanRecord, b: ScanRecord) => {
      const R = 6371;
      const dLat = toRad(b.latitude - a.latitude);
      const dLon = toRad(b.longitude - a.longitude);
      const x =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(a.latitude)) *
          Math.cos(toRad(b.latitude)) *
          Math.sin(dLon / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    };
    const grouped: Record<string, ScanRecord[]> = {};
    [...timeFilteredScans]
      .sort(
        (a, b) =>
          new Date(a.scanned_at).getTime() - new Date(b.scanned_at).getTime()
      )
      .forEach((s) => {
        if (!grouped[s.rep_id]) grouped[s.rep_id] = [];
        grouped[s.rep_id].push(s);
      });
    const out: Record<string, number> = {};
    Object.entries(grouped).forEach(([id, arr]) => {
      let sum = 0;
      for (let i = 1; i < arr.length; i++) {
        sum += haversineKm(arr[i - 1], arr[i]);
      }
      out[id] = sum;
    });
    return out;
  }, [timeFilteredScans]);

  const activeRepsCount = new Set(timeFilteredScans.map((s) => s.rep_id)).size;
  const alertScans = useMemo(
    () =>
      timeFilteredScans.filter(
        (s) => !s.is_within_geofence || s.is_mock_location
      ),
    [timeFilteredScans]
  );
  const alertCount = alertScans.length;

  const visitedDealerIds = useMemo(
    () => new Set(timeFilteredScans.map((s) => s.dealer_id)),
    [timeFilteredScans]
  );
  const unvisitedDealers = useMemo(
    () => dealers.filter((d) => !visitedDealerIds.has(d.id)),
    [dealers, visitedDealerIds]
  );

  const exportCsv = () => {
    const headers = [
      "Date & Time",
      "Rep Name",
      "ETF No",
      "Shop Name",
      "Dealer Code",
      "Check Type",
      "Distance (m)",
      "Within Geofence",
      "Mock GPS",
      "Latitude",
      "Longitude",
    ];
    const rows = filteredScans.map((s) => [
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
    a.download = `sales-routes-${timeRange}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Top Bar: Title + Time Tabs + Status Filter + Actions */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">Live Routes</h2>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                livePulse
                  ? "bg-emerald-500 text-white"
                  : "bg-emerald-100 text-emerald-800"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
              LIVE
            </span>
          </div>

          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-xs font-medium">
            {(
              [
                ["today", "Today"],
                ["week", "This Week"],
                ["month", "This Month"],
                ["all", "All"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                onClick={() => setTimeRange(val)}
                className={`px-3 py-1.5 rounded-md transition ${
                  timeRange === val
                    ? "bg-white text-blue-700 shadow-sm font-semibold"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 bg-white"
          >
            <option value="any">Status: Any</option>
            <option value="online">Online (On Duty)</option>
            <option value="offline">Offline</option>
            <option value="arrived">Arrived (Check-In)</option>
            <option value="completed">Completed (Check-Out)</option>
            <option value="alerts">Alerts (Out of Range / Mock)</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {isAdmin && (
            <button
              onClick={exportCsv}
              disabled={filteredScans.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {earlyAlerts.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-900 space-y-1">
          <p className="font-bold flex items-center gap-1.5 text-rose-700">
            <AlertTriangle className="w-4 h-4" />
            Early Off-Duty Alert (Ended Day before 7:00 PM)
          </p>
          <div className="flex flex-wrap gap-2">
            {earlyAlerts.map((a) => (
              <span key={a.id} className="px-2 py-0.5 rounded bg-white border border-rose-200 font-medium">
                {a.reps?.full_name} ({new Date(a.recorded_at).toLocaleTimeString()})
              </span>
            ))}
          </div>
        </div>
      )}

      {repLocations.some((l) => l.gps_enabled === false) && (
        <div className="bg-rose-600 text-white rounded-xl p-3 text-xs space-y-1 shadow-sm">
          <p className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            GPS Turned OFF Alert!
          </p>
          <div className="flex flex-wrap gap-2">
            {repLocations
              .filter((l) => l.gps_enabled === false)
              .map((l) => (
                <span
                  key={l.rep_id}
                  className="px-2 py-0.5 rounded bg-rose-800/80 border border-rose-300/40 font-semibold"
                >
                  {l.reps?.full_name ?? "Sales Rep"} turned OFF GPS!
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Compact KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Scans ({timeRange})</p>
            <p className="text-xl font-bold mt-0.5">{timeFilteredScans.length}</p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">Active Reps</p>
            <p className="text-xl font-bold mt-0.5">{activeRepsCount}</p>
          </div>
          <Users className="w-5 h-5 text-blue-500" />
        </div>
        <button
          type="button"
          onClick={() => setShowUnvisited((v) => !v)}
          className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between text-left hover:bg-slate-50"
        >
          <div>
            <p className="text-xs text-slate-500">Unvisited Shops</p>
            <p className="text-xl font-bold mt-0.5 text-amber-600">
              {unvisitedDealers.length} / {dealers.length}
            </p>
          </div>
          <Store className="w-5 h-5 text-amber-500" />
        </button>
        <button
          type="button"
          onClick={() => setShowAlerts((v) => !v)}
          className="bg-white p-3.5 rounded-xl border border-slate-200 flex items-center justify-between text-left hover:bg-rose-50/40"
        >
          <div>
            <p className="text-xs text-slate-500">GPS / Range Alerts (Click)</p>
            <p className="text-xl font-bold mt-0.5 text-rose-600">{alertCount}</p>
          </div>
          <AlertTriangle className="w-5 h-5 text-rose-500" />
        </button>
      </div>

      {showAlerts && alertScans.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs space-y-1.5">
          <p className="font-bold text-rose-900">
            GPS / Out-of-Range Alerts ({alertScans.length}):
          </p>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {alertScans.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-rose-200"
              >
                <span>
                  <strong>{s.reps?.full_name}</strong> at{" "}
                  <strong>{s.dealers?.shop_name}</strong> —{" "}
                  {s.is_mock_location
                    ? "Fake/Mock GPS!"
                    : `${Math.round(s.distance_m ?? 0)}m away (Out of Range)`}
                </span>
                <span className="text-slate-500">
                  {new Date(s.scanned_at).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {showUnvisited && unvisitedDealers.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs">
          <p className="font-bold text-amber-900 mb-2">
            Unvisited Shops ({timeRange}): {unvisitedDealers.length}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {unvisitedDealers.map((d) => (
              <span
                key={d.id}
                className="px-2 py-1 rounded-md bg-white border border-amber-200 text-slate-800 font-medium"
              >
                {d.shop_name} ({d.dealer_code})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Main Split View: Left Rep Panel + Right Live Route Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Rep List Panel (like reference screenshot) */}
        <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col max-h-[550px]">
          <div className="p-3 border-b border-slate-200 space-y-2 bg-slate-50">
            <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-100 text-purple-800">
                <span className="w-2 h-2 rounded-full bg-purple-600" /> Arrived
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                <span className="w-2 h-2 rounded-full bg-emerald-600" /> Completed
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800">
                <span className="w-2 h-2 rounded-full bg-rose-600" /> Alert
              </span>
            </div>

            <select
              value={dropdownRepId}
              onChange={(e) => {
                const val = e.target.value;
                setDropdownRepId(val);
                if (!val) {
                  selectAllReps();
                } else {
                  setSelectedRepIds([val]);
                }
              }}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
            >
              <option value="">All Reps ({reps.length})</option>
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.full_name} ({r.employee_code})
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Quick Search Rep / ETF..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>
                {selectedRepIds.length} / {reps.length} selected
              </span>
              <div className="flex gap-2">
                <button
                  onClick={selectAllReps}
                  className="text-blue-600 hover:underline font-medium"
                >
                  All
                </button>
                <button
                  onClick={clearAllReps}
                  className="text-slate-500 hover:underline"
                >
                  Clear
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
            {filteredReps.map((rep) => {
              const checked = selectedRepIds.includes(rep.id);
              const color = repColorMap[rep.id] ?? "#2563eb";
              const count = scansCountByRep[rep.id] ?? 0;
              const lastScan = lastScanByRep[rep.id];
              const isArrived = lastScan?.check_type === "check_in";
              const loc = locByRep[rep.id];
              let isOnline = false;
              if (loc?.is_on_duty === true) {
                const now = new Date();
                const upd = new Date(loc.updated_at);
                const sameDay =
                  upd.getFullYear() === now.getFullYear() &&
                  upd.getMonth() === now.getMonth() &&
                  upd.getDate() === now.getDate();
                const sevenPm = new Date(
                  now.getFullYear(),
                  now.getMonth(),
                  now.getDate(),
                  19,
                  0,
                  0
                ).getTime();
                isOnline =
                  sameDay &&
                  !(now.getTime() >= sevenPm && upd.getTime() < sevenPm);
              }
              const isIdleOver1h =
                isArrived &&
                lastScan &&
                Date.now() - new Date(lastScan.scanned_at).getTime() >
                  60 * 60 * 1000;
              const km = kmByRep[rep.id] ?? 0;

              return (
                <label
                  key={rep.id}
                  className={`flex items-center gap-2.5 p-3 cursor-pointer transition ${
                    checked ? "bg-sky-50/80 hover:bg-sky-100/70" : "hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRep(rep.id)}
                    className="rounded border-slate-300"
                  />
                  {rep.avatar_url ? (
                    <img
                      src={rep.avatar_url}
                      alt={rep.full_name}
                      className="w-9 h-9 rounded-full object-cover shrink-0 border-2 shadow-sm"
                      style={{ borderColor: isOnline ? "#10b981" : "#dc2626" }}
                    />
                  ) : (
                    <div
                      className="w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0 border-2 shadow-sm"
                      style={{
                        backgroundColor: color,
                        borderColor: isOnline ? "#10b981" : "#dc2626",
                      }}
                    >
                      {getInitials(rep.full_name)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {rep.full_name}
                      </p>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                        {count}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      ETF: {rep.employee_code} •{" "}
                      <span
                        className={
                          isOnline
                            ? "text-emerald-600 font-semibold"
                            : "text-rose-600 font-semibold"
                        }
                      >
                        {isOnline ? "● Online" : "● Offline"}
                      </span>
                      {loc?.gps_enabled === false && (
                        <span className="text-rose-600 font-bold">
                          {" "}• ⚠ GPS OFF
                        </span>
                      )}
                      {loc?.battery_pct != null && (
                        <span> • 🔋{loc.battery_pct}%</span>
                      )}
                    </p>
                    <p className="text-[10px] text-slate-500 truncate">
                      {km.toFixed(1)} km •{" "}
                      {isIdleOver1h ? (
                        <span className="text-rose-600 font-bold">
                          ⚠ Idle 1h+
                        </span>
                      ) : lastScan ? (
                        <span
                          className={
                            isArrived
                              ? "text-purple-700 font-medium"
                              : "text-emerald-700 font-medium"
                          }
                        >
                          {isArrived ? "At Shop" : "Out"}
                        </span>
                      ) : (
                        "Idle"
                      )}
                    </p>
                  </div>
                </label>
              );
            })}
            {filteredReps.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500">
                No sales reps found.
              </div>
            )}
          </div>
        </div>

        {/* Center Live Route Map */}
        <div className="lg:col-span-9 bg-white p-3 rounded-xl border border-slate-200">
          <LiveMap
            dealers={dealers}
            reps={reps}
            beats={beats}
            repColorMap={repColorMap}
            selectedRepIds={selectedRepIds}
            repLocations={repLocations}
            scans={filteredScans}
          />
        </div>
      </div>

      {/* Live Scan Feed Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2 text-sm">
            <Clock className="w-4 h-4 text-blue-600" />
            Live QR Scan Feed
          </h3>
          <span className="text-xs text-slate-500">
            Showing {filteredScans.length} scan(s)
          </span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading live feed...
          </div>
        ) : filteredScans.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No scans match your current filters.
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
                {filteredScans.map((scan) => (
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
                      <div className="font-medium text-slate-900 flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor:
                              repColorMap[scan.rep_id] ?? "#2563eb",
                          }}
                        />
                        {scan.reps?.full_name ?? "Unknown Rep"}
                      </div>
                      <div className="text-xs text-slate-500 pl-4">
                        ETF: {scan.reps?.employee_code}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">
                        {scan.dealers?.shop_name ?? "Unknown Shop"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {scan.dealers?.dealer_code}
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
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                            scan.check_type === "check_in"
                              ? "bg-purple-100 text-purple-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {scan.check_type === "check_in"
                            ? "Arrived (In)"
                            : "Completed (Out)"}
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
