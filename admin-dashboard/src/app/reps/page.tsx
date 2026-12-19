"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Shield,
  Trash2,
  UserCheck,
  UserX,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { DashboardUser, Rep } from "@/lib/types";

const PERMISSION_OPTIONS = [
  { key: "live_map", label: "Live Map" },
  { key: "dealers", label: "Dealers & QR" },
  { key: "beats", label: "Beat Plans" },
  { key: "orders", label: "Orders & Accounts" },
  { key: "expenses", label: "Expenses & Leaves" },
  { key: "reps", label: "Sales Reps (Read)" },
  { key: "reports", label: "Reports & Att." },
];

export default function RepsPage() {
  const [reps, setReps] = useState<Rep[]>([]);
  const [startTimes, setStartTimes] = useState<Record<string, string>>({});
  const [dashUsers, setDashUsers] = useState<DashboardUser[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [showUserForm, setShowUserForm] = useState(false);
  const [visiblePins, setVisiblePins] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState("");

  const [form, setForm] = useState({
    employee_code: "",
    full_name: "",
    phone: "",
    email: "",
    pin: "",
  });

  const [userForm, setUserForm] = useState({
    username: "",
    full_name: "",
    password: "",
    role: "viewer" as "admin" | "manager" | "viewer",
    permissions: ["live_map", "reports"] as string[],
  });

  const loadAll = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin");

    if (!isSupabaseConfigured) return;

    const todayStr = new Date().toISOString().slice(0, 10);
    const [repsRes, attRes] = await Promise.all([
      supabase
        .from("reps")
        .select("*")
        .order("pin_reset_requested", { ascending: false })
        .order("created_at", { ascending: false }),
      supabase
        .from("attendance")
        .select("rep_id, recorded_at")
        .eq("action", "start_day")
        .gte("recorded_at", `${todayStr}T00:00:00.000Z`)
        .order("recorded_at", { ascending: true }),
    ]);

    if (repsRes.error) {
      setErrorMsg(repsRes.error.message);
    } else if (repsRes.data) {
      setErrorMsg("");
      setReps(repsRes.data as Rep[]);
    }

    if (attRes.data) {
      const map: Record<string, string> = {};
      attRes.data.forEach((a) => {
        if (!map[a.rep_id]) {
          map[a.rep_id] = new Date(a.recorded_at).toLocaleTimeString();
        }
      });
      setStartTimes(map);
    }

    if (role === "admin") {
      const usersRes = await supabase
        .from("dashboard_users")
        .select("*")
        .order("created_at", { ascending: false });
      if (usersRes.data) setDashUsers(usersRes.data as DashboardUser[]);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddRep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) return;

    const { error } = await supabase.from("reps").insert({
      employee_code: form.employee_code.trim().toUpperCase(),
      full_name: form.full_name.trim(),
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      pin: form.pin.trim() || null,
      is_active: true,
    });

    if (error) {
      alert("Error adding rep: " + error.message);
      return;
    }

    setForm({
      employee_code: "",
      full_name: "",
      phone: "",
      email: "",
      pin: "",
    });
    setShowForm(false);
    loadAll();
  };

  const toggleActive = async (rep: Rep) => {
    await supabase
      .from("reps")
      .update({ is_active: !rep.is_active })
      .eq("id", rep.id);
    loadAll();
  };

  const handleDeleteRep = async (rep: Rep) => {
    if (
      !window.confirm(
        `Delete rep "${rep.full_name}" (ETF: ${rep.employee_code})?`
      )
    ) {
      return;
    }
    const { error } = await supabase.from("reps").delete().eq("id", rep.id);
    if (error) {
      alert("Error deleting rep: " + error.message);
      return;
    }
    loadAll();
  };

  const handleIgnorePinReset = async (rep: Rep) => {
    const { error } = await supabase
      .from("reps")
      .update({
        pin_reset_requested: false,
        pin_reset_requested_at: null,
      })
      .eq("id", rep.id);

    if (error) {
      alert("Error dismissing notification: " + error.message);
      return;
    }
    loadAll();
  };

  const handleResetPin = async (rep: Rep) => {
    const newPin = window.prompt(
      `Enter new PIN for ${rep.full_name} (ETF: ${rep.employee_code}):`,
      rep.pin ?? ""
    );
    if (newPin === null || !newPin.trim()) return;

    const { error } = await supabase
      .from("reps")
      .update({
        pin: newPin.trim(),
        pin_reset_requested: false,
        pin_reset_requested_at: null,
      })
      .eq("id", rep.id);

    if (error) {
      alert("Error updating PIN: " + error.message);
      return;
    }
    setVisiblePins((prev) => ({ ...prev, [rep.id]: true }));
    loadAll();
  };

  const togglePermission = (key: string) => {
    setUserForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(key)
        ? prev.permissions.filter((p) => p !== key)
        : [...prev.permissions, key],
    }));
  };

  const handleAddDashUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from("dashboard_users").insert({
      username: userForm.username.trim().toLowerCase(),
      full_name: userForm.full_name.trim(),
      password: userForm.password,
      role: userForm.role,
      permissions: userForm.permissions,
      is_active: true,
    });
    if (error) {
      alert("Error adding dashboard user: " + error.message);
      return;
    }
    setUserForm({
      username: "",
      full_name: "",
      password: "",
      role: "viewer",
      permissions: ["live_map", "reports"],
    });
    setShowUserForm(false);
    loadAll();
  };

  const toggleUserActive = async (u: DashboardUser) => {
    await supabase
      .from("dashboard_users")
      .update({ is_active: !u.is_active })
      .eq("id", u.id);
    loadAll();
  };

  return (
    <div className="space-y-8">
      {/* Sales Reps Section */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Sales Reps</h2>
            <p className="text-sm text-slate-500">
              Start-day times, ETF approvals, and Admin PIN management
            </p>
          </div>

          {isAdmin && (
            <button
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
            >
              <Plus className="w-4 h-4" />
              Add Sales Rep
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            <strong>Database Error:</strong> {errorMsg}
          </div>
        )}

        {showForm && isAdmin && (
          <form
            onSubmit={handleAddRep}
            className="bg-white p-5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                ETF Number *
              </label>
              <input
                required
                placeholder="4521"
                value={form.employee_code}
                onChange={(e) =>
                  setForm({ ...form, employee_code: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Full Name *
              </label>
              <input
                required
                placeholder="Amal Fernando"
                value={form.full_name}
                onChange={(e) =>
                  setForm({ ...form, full_name: e.target.value })
                }
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Phone
              </label>
              <input
                placeholder="0771234567"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                4-Digit PIN
              </label>
              <input
                placeholder="1234"
                value={form.pin}
                onChange={(e) => setForm({ ...form, pin: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="w-full px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
              >
                Save Rep
              </button>
            </div>
          </form>
        )}

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">ETF No</th>
                  <th className="px-4 py-3">Full Name</th>
                  <th className="px-4 py-3">Start Day Today</th>
                  {isAdmin && <th className="px-4 py-3">PIN (Admin Only)</th>}
                  <th className="px-4 py-3">Status</th>
                  {isAdmin && <th className="px-4 py-3">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reps.map((r) => {
                  const showPin = Boolean(visiblePins[r.id]);
                  return (
                    <tr
                      key={r.id}
                      className={
                        r.pin_reset_requested
                          ? "bg-amber-50/70 hover:bg-amber-50"
                          : "hover:bg-slate-50"
                      }
                    >
                      <td className="px-4 py-3 font-mono font-medium">
                        {r.employee_code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">
                          {r.full_name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {r.phone ?? "-"}
                        </div>
                        {r.pin_reset_requested && (
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                              <AlertTriangle className="w-3 h-3" />
                              Forgot PIN Reset Requested!
                            </span>
                            {isAdmin && (
                              <button
                                onClick={() => handleIgnorePinReset(r)}
                                className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10px] font-semibold transition"
                              >
                                Ignore
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">
                        {startTimes[r.id] ? (
                          <span className="text-emerald-700">
                            {startTimes[r.id]}
                          </span>
                        ) : (
                          <span className="text-slate-400">Not started</span>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs bg-slate-100 px-2 py-0.5 rounded">
                              {r.pin
                                ? showPin
                                  ? r.pin
                                  : "••••"
                                : "Not set"}
                            </span>
                            {r.pin && (
                              <button
                                onClick={() =>
                                  setVisiblePins((p) => ({
                                    ...p,
                                    [r.id]: !p[r.id],
                                  }))
                                }
                                className="text-slate-500 hover:text-slate-900"
                              >
                                {showPin ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                            <button
                              onClick={() => handleResetPin(r)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 hover:underline"
                            >
                              <KeyRound className="w-3 h-3" />
                              Reset
                            </button>
                          </div>
                        </td>
                      )}
                      <td className="px-4 py-3">
                        {r.is_active ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                            <UserCheck className="w-3 h-3" /> Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800">
                            <UserX className="w-3 h-3" /> Pending / Inactive
                          </span>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <button
                              onClick={() => toggleActive(r)}
                              className="text-xs font-medium text-blue-600 hover:underline"
                            >
                              {r.is_active ? "Deactivate" : "Approve / Activate"}
                            </button>
                            <button
                              onClick={() => handleDeleteRep(r)}
                              className="text-rose-600 hover:text-rose-800"
                              title="Delete Rep"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {reps.length === 0 && (
                  <tr>
                    <td
                      colSpan={isAdmin ? 6 : 4}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No sales reps found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Admin-Only: Dashboard Users with Granular Module Checkboxes */}
      {isAdmin && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Shield className="w-5 h-5 text-indigo-600" />
                Dashboard Users & Custom Access
              </h3>
              <p className="text-xs text-slate-500">
                Choose exact modules each user can access (e.g., Accounts sees
                Orders/Expenses only; HR sees Reports/Attendance only).
              </p>
            </div>
            <button
              onClick={() => setShowUserForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Dashboard User
            </button>
          </div>

          {showUserForm && (
            <form
              onSubmit={handleAddDashUser}
              className="bg-white p-4 rounded-xl border border-slate-200 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  required
                  placeholder="Username (e.g. accounts1)"
                  value={userForm.username}
                  onChange={(e) =>
                    setUserForm({ ...userForm, username: e.target.value })
                  }
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
                <input
                  required
                  placeholder="Full Name"
                  value={userForm.full_name}
                  onChange={(e) =>
                    setUserForm({ ...userForm, full_name: e.target.value })
                  }
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
                <input
                  required
                  type="password"
                  placeholder="Password"
                  value={userForm.password}
                  onChange={(e) =>
                    setUserForm({ ...userForm, password: e.target.value })
                  }
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
                <select
                  value={userForm.role}
                  onChange={(e) =>
                    setUserForm({
                      ...userForm,
                      role: e.target.value as "admin" | "manager" | "viewer",
                    })
                  }
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
                >
                  <option value="viewer">Custom / Accountant / HR</option>
                  <option value="manager">Area Manager</option>
                  <option value="admin">Admin (Full Access)</option>
                </select>
              </div>

              {userForm.role !== "admin" && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700 mb-2">
                    Select Allowed Modules for this User:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {PERMISSION_OPTIONS.map((opt) => (
                      <label
                        key={opt.key}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={userForm.permissions.includes(opt.key)}
                          onChange={() => togglePermission(opt.key)}
                        />
                        {opt.label}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
                >
                  Create User
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Username</th>
                  <th className="px-4 py-3">Full Name</th>
                  <th className="px-4 py-3">Role & Permissions</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dashUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-mono font-medium">
                      {u.username}
                    </td>
                    <td className="px-4 py-3">{u.full_name}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className="uppercase font-semibold">{u.role}</span>
                      {u.role !== "admin" && Array.isArray(u.permissions) && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {u.permissions.join(", ")}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {u.is_active ? "Active" : "Disabled"}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => toggleUserActive(u)}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        {u.is_active ? "Disable" : "Enable"}
                      </button>
                    </td>
                  </tr>
                ))}
                {dashUsers.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-xs text-slate-500"
                    >
                      No extra dashboard users created yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
