"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, UserCheck, UserX } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Rep } from "@/lib/types";

export default function RepsPage() {
  const [reps, setReps] = useState<Rep[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    employee_code: "",
    full_name: "",
    phone: "",
    email: "",
  });

  const loadReps = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const { data } = await supabase
      .from("reps")
      .select("*")
      .order("created_at", { ascending: false });
    if (data) setReps(data as Rep[]);
  }, []);

  useEffect(() => {
    loadReps();
  }, [loadReps]);

  const handleAddRep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) return;

    const { error } = await supabase.from("reps").insert({
      employee_code: form.employee_code.trim(),
      full_name: form.full_name.trim(),
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
    });

    if (error) {
      alert("Error adding rep: " + error.message);
      return;
    }

    setForm({ employee_code: "", full_name: "", phone: "", email: "" });
    setShowForm(false);
    loadReps();
  };

  const toggleActive = async (rep: Rep) => {
    await supabase
      .from("reps")
      .update({ is_active: !rep.is_active })
      .eq("id", rep.id);
    loadReps();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Sales Reps</h2>
          <p className="text-sm text-slate-500">
            Register field sales representatives and manage active status
          </p>
        </div>

        <button
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
        >
          <Plus className="w-4 h-4" />
          Add Sales Rep
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleAddRep}
          className="bg-white p-5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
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
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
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
              Email
            </label>
            <input
              type="email"
              placeholder="amal@company.lk"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-slate-200 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
            >
              Save Sales Rep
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
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reps.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-medium">
                    {r.employee_code}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {r.full_name}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{r.phone ?? "-"}</td>
                  <td className="px-4 py-3 text-slate-600">{r.email ?? "-"}</td>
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
                  <td className="px-4 py-3">
                    <button
                      onClick={() => toggleActive(r)}
                      className="text-xs font-medium text-blue-600 hover:underline"
                    >
                      {r.is_active ? "Deactivate" : "Approve / Activate"}
                    </button>
                  </td>
                </tr>
              ))}
              {reps.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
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
  );
}
