"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarOff, Check, Receipt, X } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Expense, LeaveRequest } from "@/lib/types";

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const loadAll = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin" || role === "manager");
    if (!isSupabaseConfigured) return;

    const [eRes, lRes] = await Promise.all([
      supabase
        .from("expenses")
        .select("*, reps(id, full_name, employee_code)")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("leaves")
        .select("*, reps(id, full_name, employee_code)")
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    if (eRes.data) setExpenses(eRes.data as Expense[]);
    if (lRes.data) setLeaves(lRes.data as LeaveRequest[]);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const setExpenseStatus = async (id: string, status: "approved" | "rejected") => {
    const { error } = await supabase.from("expenses").update({ status }).eq("id", id);
    if (error) {
      alert("Error updating expense: " + error.message);
      return;
    }
    loadAll();
  };

  const setLeaveStatus = async (id: string, status: "approved" | "rejected") => {
    const { error } = await supabase.from("leaves").update({ status }).eq("id", id);
    if (error) {
      alert("Error updating leave: " + error.message);
      return;
    }
    loadAll();
  };

  return (
    <div className="space-y-8">
      {/* Expense Claims */}
      <div className="space-y-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="w-6 h-6 text-emerald-600" />
            Expense Claims (Petrol / Food / Other)
          </h2>
          <p className="text-sm text-slate-500">
            Review bill photos and approve or reject field claims
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Amount (Rs.)</th>
                  <th className="px-4 py-3">Bill Photo</th>
                  <th className="px-4 py-3">Status</th>
                  {isAdmin && <th className="px-4 py-3">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="px-4 py-3 text-xs">{new Date(ex.created_at).toLocaleDateString()}</td>
                    <td className="px-4 py-3 font-medium">{ex.reps?.full_name ?? "-"}</td>
                    <td className="px-4 py-3 capitalize">{ex.category}</td>
                    <td className="px-4 py-3 font-bold">{Number(ex.amount).toLocaleString()}</td>
                    <td className="px-4 py-3">
                      {ex.receipt_photo_url ? (
                        <a
                          href={ex.receipt_photo_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 hover:underline"
                        >
                          View Bill
                        </a>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="px-4 py-3 uppercase text-xs font-semibold">
                      <span
                        className={`inline-flex px-2.5 py-1 rounded-md border ${
                          ex.status === "approved"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : ex.status === "rejected"
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}
                      >
                        {ex.status}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setExpenseStatus(ex.id, "approved")}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-medium transition"
                            title="Approve Expense"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpenseStatus(ex.id, "rejected")}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-medium transition"
                            title="Reject Expense"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {expenses.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      No expense claims submitted yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Leave Requests */}
      <div className="space-y-3">
        <div>
          <h3 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <CalendarOff className="w-5 h-5 text-amber-600" />
            Leave Requests
          </h3>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Leave Date</th>
                <th className="px-4 py-3">Rep</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                {isAdmin && <th className="px-4 py-3">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leaves.map((lv) => (
                <tr key={lv.id}>
                  <td className="px-4 py-3 font-medium">{lv.leave_date}</td>
                  <td className="px-4 py-3">{lv.reps?.full_name ?? "-"}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{lv.reason ?? "-"}</td>
                  <td className="px-4 py-3 uppercase text-xs font-semibold">
                    <span
                      className={`inline-flex px-2.5 py-1 rounded-md border ${
                        lv.status === "approved"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : lv.status === "rejected"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-amber-50 text-amber-700 border-amber-200"
                      }`}
                    >
                      {lv.status}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3">
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLeaveStatus(lv.id, "approved")}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-medium transition"
                          title="Approve Leave"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setLeaveStatus(lv.id, "rejected")}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-medium transition"
                          title="Reject Leave"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {leaves.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No leave requests yet.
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
