"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Route, Trash2 } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { BeatPlan, Dealer, Rep } from "@/lib/types";

export default function BeatsPage() {
  const [plans, setPlans] = useState<BeatPlan[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

  const [planDate, setPlanDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [repId, setRepId] = useState("");
  const [dealerId, setDealerId] = useState("");
  const [stopOrder, setStopOrder] = useState("1");
  const [notes, setNotes] = useState("");

  const loadAll = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin" || role === "manager");
    if (!isSupabaseConfigured) return;

    const [plansRes, repsRes, dealersRes] = await Promise.all([
      supabase
        .from("beat_plans")
        .select(
          "*, reps(id, full_name, employee_code), dealers(id, dealer_code, shop_name, address)"
        )
        .eq("plan_date", planDate)
        .order("stop_order", { ascending: true }),
      supabase.from("reps").select("*").eq("is_active", true).order("full_name"),
      supabase
        .from("dealers")
        .select("*")
        .eq("is_active", true)
        .order("shop_name"),
    ]);

    if (plansRes.data) setPlans(plansRes.data as BeatPlan[]);
    if (repsRes.data) setReps(repsRes.data as Rep[]);
    if (dealersRes.data) setDealers(dealersRes.data as Dealer[]);
  }, [planDate]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repId || !dealerId) return;

    const { error } = await supabase.from("beat_plans").insert({
      rep_id: repId,
      dealer_id: dealerId,
      plan_date: planDate,
      stop_order: parseInt(stopOrder, 10) || 1,
      notes: notes.trim() || null,
    });
    if (error) {
      alert("Error assigning beat: " + error.message);
      return;
    }
    setStopOrder(String((parseInt(stopOrder, 10) || 1) + 1));
    setNotes("");
    loadAll();
  };

  const handleDelete = async (id: string) => {
    await supabase.from("beat_plans").delete().eq("id", id);
    loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Route className="w-6 h-6 text-blue-600" />
            Daily Beat / Route Plans
          </h2>
          <p className="text-sm text-slate-500">
            Assign daily outlets & stop order for each sales rep
          </p>
        </div>

        <input
          type="date"
          value={planDate}
          onChange={(e) => setPlanDate(e.target.value)}
          className="px-3 py-2 border border-slate-200 rounded-lg bg-white text-sm font-medium"
        />
      </div>

      {isAdmin && (
        <form
          onSubmit={handleAssign}
          className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-xs text-slate-600 mb-1">
              Sales Rep *
            </label>
            <select
              required
              value={repId}
              onChange={(e) => setRepId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
            >
              <option value="">Select Rep</option>
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.full_name} ({r.employee_code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">
              Outlet / Shop *
            </label>
            <select
              required
              value={dealerId}
              onChange={(e) => setDealerId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white"
            >
              <option value="">Select Shop</option>
              {dealers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.shop_name} ({d.dealer_code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">
              Stop Order #
            </label>
            <input
              type="number"
              min={1}
              value={stopOrder}
              onChange={(e) => setStopOrder(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">Notes</label>
            <input
              placeholder="Collect payment"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            <Plus className="w-4 h-4" />
            Assign Stop
          </button>
        </form>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Stop #</th>
                <th className="px-4 py-3">Sales Rep</th>
                <th className="px-4 py-3">Shop / Dealer</th>
                <th className="px-4 py-3">Notes</th>
                {isAdmin && <th className="px-4 py-3">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {plans.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-bold text-blue-700">
                    #{p.stop_order}
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {p.reps?.full_name ?? "-"} ({p.reps?.employee_code ?? "-"})
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">
                      {p.dealers?.shop_name ?? "-"}
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.dealers?.address ?? ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {p.notes ?? "-"}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3">
                      <button
                        onClick={() => handleDelete(p.id)}
                        className="text-rose-600 hover:text-rose-800"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {plans.length === 0 && (
                <tr>
                  <td
                    colSpan={isAdmin ? 5 : 4}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No beat stops assigned for {planDate}.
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
