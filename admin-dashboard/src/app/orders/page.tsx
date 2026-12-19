"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Package,
  Pencil,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { BeatPlan, Collection, Dealer, Order, Product, Rep } from "@/lib/types";

export default function OrdersPage() {
  const [tab, setTab] = useState<"orders" | "collections" | "products">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [beats, setBeats] = useState<BeatPlan[]>([]);
  const [scannedDealerIdsByRep, setScannedDealerIdsByRep] = useState<
    Record<string, string[]>
  >({});
  const [isAdmin, setIsAdmin] = useState(false);

  const [repFilter, setRepFilter] = useState("");
  const [dealerFilter, setDealerFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");

  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [pForm, setPForm] = useState({
    sku: "",
    name: "",
    unit_price: "",
    stock_qty: "",
  });

  const loadAll = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin");
    if (!isSupabaseConfigured) return;

    const [oRes, cRes, pRes, rRes, dRes, bRes, sRes] = await Promise.all([
      supabase
        .from("orders")
        .select("*, reps(id, full_name, employee_code), dealers(id, dealer_code, shop_name)")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("collections")
        .select("*, reps(id, full_name, employee_code), dealers(id, dealer_code, shop_name)")
        .order("collected_at", { ascending: false })
        .limit(200),
      supabase.from("products").select("*").order("name"),
      supabase.from("reps").select("*").order("full_name"),
      supabase.from("dealers").select("*").order("shop_name"),
      supabase.from("beat_plans").select("rep_id, dealer_id"),
      supabase.from("scans").select("rep_id, dealer_id").limit(500),
    ]);

    if (oRes.data) setOrders(oRes.data as Order[]);
    if (cRes.data) setCollections(cRes.data as Collection[]);
    if (pRes.data) setProducts(pRes.data as Product[]);
    if (rRes.data) setReps(rRes.data as Rep[]);
    if (dRes.data) setDealers(dRes.data as Dealer[]);
    if (bRes.data) setBeats(bRes.data as BeatPlan[]);
    if (sRes.data) {
      const map: Record<string, Set<string>> = {};
      sRes.data.forEach((row) => {
        if (!map[row.rep_id]) map[row.rep_id] = new Set();
        map[row.rep_id].add(row.dealer_id);
      });
      const out: Record<string, string[]> = {};
      Object.entries(map).forEach(([k, v]) => {
        out[k] = Array.from(v);
      });
      setScannedDealerIdsByRep(out);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (repFilter && o.rep_id !== repFilter) return false;
      if (dealerFilter && o.dealer_id !== dealerFilter) return false;
      return true;
    });
  }, [orders, repFilter, dealerFilter]);

  const filteredCollections = useMemo(() => {
    return collections.filter((c) => {
      if (repFilter && c.rep_id !== repFilter) return false;
      if (dealerFilter && c.dealer_id !== dealerFilter) return false;
      if (methodFilter && c.method !== methodFilter) return false;
      return true;
    });
  }, [collections, repFilter, dealerFilter, methodFilter]);

  const setOrderStatus = async (id: string, status: "approved" | "rejected") => {
    const { error } = await supabase.from("orders").update({ status }).eq("id", id);
    if (error) {
      alert("Error updating order: " + error.message);
      return;
    }
    loadAll();
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      sku: pForm.sku.trim().toUpperCase(),
      name: pForm.name.trim(),
      unit_price: parseFloat(pForm.unit_price) || 0,
      stock_qty: parseInt(pForm.stock_qty, 10) || 0,
    };

    const { error } = editingProductId
      ? await supabase.from("products").update(payload).eq("id", editingProductId)
      : await supabase.from("products").insert(payload);

    if (error) {
      alert("Error saving product: " + error.message);
      return;
    }
    setEditingProductId(null);
    setPForm({ sku: "", name: "", unit_price: "", stock_qty: "" });
    loadAll();
  };

  const startEditProduct = (p: Product) => {
    setEditingProductId(p.id);
    setPForm({
      sku: p.sku,
      name: p.name,
      unit_price: String(p.unit_price),
      stock_qty: String(p.stock_qty),
    });
  };

  const handleDeleteProduct = async (p: Product) => {
    if (!window.confirm(`Delete product "${p.name}"?`)) return;
    await supabase.from("products").delete().eq("id", p.id);
    loadAll();
  };

  const repSpecificDealers = useMemo(() => {
    if (!repFilter) return dealers;
    const beatIds = new Set(
      beats.filter((b) => b.rep_id === repFilter).map((b) => b.dealer_id)
    );
    const colIds = new Set(
      collections.filter((c) => c.rep_id === repFilter).map((c) => c.dealer_id)
    );
    const scanIds = new Set(scannedDealerIdsByRep[repFilter] ?? []);
    const matched = dealers.filter(
      (d) =>
        d.created_by_rep_id === repFilter ||
        beatIds.has(d.id) ||
        colIds.has(d.id) ||
        scanIds.has(d.id)
    );
    return matched.length > 0 ? matched : dealers;
  }, [dealers, beats, collections, scannedDealerIdsByRep, repFilter]);

  const totalCash = filteredCollections
    .filter((c) => c.method === "cash")
    .reduce((sum, c) => sum + Number(c.amount), 0);
  const totalCheque = filteredCollections
    .filter((c) => c.method === "cheque")
    .reduce((sum, c) => sum + Number(c.amount), 0);
  const totalBank = filteredCollections
    .filter((c) => c.method === "bank_transfer")
    .reduce((sum, c) => sum + Number(c.amount), 0);
  const totalPending = filteredCollections
    .filter((c) => c.method === "pending" || c.method === "credit")
    .reduce((sum, c) => sum + Number(c.amount), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Orders, Collections & Catalog
          </h2>
          <p className="text-sm text-slate-500">
            Filter by Rep & Shop, approve orders, track cash/cheque/credit &
            manage catalog
          </p>
        </div>

        <button
          onClick={() => window.print()}
          className="no-print inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium"
        >
          <Printer className="w-3.5 h-3.5" />
          Print Summary
        </button>
      </div>

      {/* Tabs */}
      <div className="no-print space-y-3">
        <div className="flex gap-2 bg-slate-100 p-1 rounded-xl w-fit text-xs font-semibold">
          <button
            onClick={() => setTab("orders")}
            className={`px-4 py-2 rounded-lg flex items-center gap-1.5 ${
              tab === "orders" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" /> Orders ({filteredOrders.length})
          </button>
          <button
            onClick={() => setTab("collections")}
            className={`px-4 py-2 rounded-lg flex items-center gap-1.5 ${
              tab === "collections" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            <Wallet className="w-3.5 h-3.5" /> Collections ({filteredCollections.length})
          </button>
          <button
            onClick={() => setTab("products")}
            className={`px-4 py-2 rounded-lg flex items-center gap-1.5 ${
              tab === "products" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            <Package className="w-3.5 h-3.5" /> Catalog ({products.length})
          </button>
        </div>

        {tab !== "products" && (
          <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Sales Rep
              </label>
              <select
                value={repFilter}
                onChange={(e) => {
                  setRepFilter(e.target.value);
                  setDealerFilter("");
                }}
                className="px-3 py-2 border border-slate-200 rounded-lg bg-white min-w-[160px]"
              >
                <option value="">All Reps</option>
                {reps.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.full_name} ({r.employee_code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Dealer / Shop
              </label>
              <select
                value={dealerFilter}
                onChange={(e) => setDealerFilter(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-lg bg-white min-w-[180px]"
              >
                <option value="">
                  {repFilter ? "All Rep's Shops" : "All Shops"}
                </option>
                {repSpecificDealers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.shop_name}
                  </option>
                ))}
              </select>
            </div>

            {tab === "collections" && (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Payment Method
                </label>
                <select
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value)}
                  className="px-3 py-2 border border-slate-200 rounded-lg bg-white min-w-[150px]"
                >
                  <option value="">All Methods</option>
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="credit">Credit</option>
                  <option value="pending">Pending Payment</option>
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Orders Tab */}
      {tab === "orders" && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Order No</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3">Shop</th>
                  <th className="px-4 py-3">Total (Rs.)</th>
                  <th className="px-4 py-3">Status</th>
                  {isAdmin && <th className="px-4 py-3">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3 font-mono font-semibold">{o.order_no}</td>
                    <td className="px-4 py-3 text-xs">{new Date(o.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3">{o.reps?.full_name ?? "-"}</td>
                    <td className="px-4 py-3">{o.dealers?.shop_name ?? "-"}</td>
                    <td className="px-4 py-3 font-bold">
                      {Number(o.total_amount).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 uppercase text-xs font-semibold">
                      <span
                        className={`px-2 py-0.5 rounded-full ${
                          o.status === "approved"
                            ? "bg-emerald-100 text-emerald-800"
                            : o.status === "rejected"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {o.status}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-3">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setOrderStatus(o.id, "approved")}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-medium transition"
                            title="Approve Order"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderStatus(o.id, "rejected")}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-medium transition"
                            title="Reject Order"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {filteredOrders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No matching field orders.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Collections Tab */}
      {tab === "collections" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Cash Collected</p>
              <p className="text-xl font-bold text-emerald-700 mt-1">
                Rs. {totalCash.toLocaleString()}
              </p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Cheque Collected</p>
              <p className="text-xl font-bold text-blue-700 mt-1">
                Rs. {totalCheque.toLocaleString()}
              </p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Bank Transfer</p>
              <p className="text-xl font-bold text-indigo-700 mt-1">
                Rs. {totalBank.toLocaleString()}
              </p>
            </div>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <p className="text-xs text-slate-500">Pending / Credit</p>
              <p className="text-xl font-bold text-amber-700 mt-1">
                Rs. {totalPending.toLocaleString()}
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3">Shop</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Ref No</th>
                  <th className="px-4 py-3">Amount (Rs.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCollections.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 text-xs">{new Date(c.collected_at).toLocaleString()}</td>
                    <td className="px-4 py-3">{c.reps?.full_name ?? "-"}</td>
                    <td className="px-4 py-3">{c.dealers?.shop_name ?? "-"}</td>
                    <td className="px-4 py-3 uppercase text-xs font-semibold">{c.method}</td>
                    <td className="px-4 py-3 text-xs">{c.reference_no ?? "-"}</td>
                    <td className="px-4 py-3 font-bold">
                      {Number(c.amount).toLocaleString()}
                    </td>
                  </tr>
                ))}
                {filteredCollections.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No matching collections.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Products Catalog Tab (Admin Edit & Delete) */}
      {tab === "products" && (
        <div className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={handleSaveProduct}
              className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-6 gap-3"
            >
              <input
                required
                placeholder="SKU (e.g. PRD-004)"
                value={pForm.sku}
                onChange={(e) => setPForm({ ...pForm, sku: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
              <input
                required
                placeholder="Product Name"
                value={pForm.name}
                onChange={(e) => setPForm({ ...pForm, name: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm sm:col-span-2"
              />
              <input
                required
                type="number"
                step="any"
                placeholder="Price (Rs.)"
                value={pForm.unit_price}
                onChange={(e) => setPForm({ ...pForm, unit_price: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
              <input
                type="number"
                placeholder="Stock Qty"
                value={pForm.stock_qty}
                onChange={(e) => setPForm({ ...pForm, stock_qty: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
              >
                <Plus className="w-4 h-4" />
                {editingProductId ? "Update" : "Add"}
              </button>
            </form>
          )}

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Product Name</th>
                  <th className="px-4 py-3">Unit Price (Rs.)</th>
                  <th className="px-4 py-3">Stock</th>
                  {isAdmin && <th className="px-4 py-3">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono font-semibold">{p.sku}</td>
                    <td className="px-4 py-3 font-medium">{p.name}</td>
                    <td className="px-4 py-3">{Number(p.unit_price).toLocaleString()}</td>
                    <td className="px-4 py-3">{p.stock_qty}</td>
                    {isAdmin && (
                      <td className="px-4 py-3">
                        <div className="flex gap-2">
                          <button
                            onClick={() => startEditProduct(p)}
                            className="p-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
                            title="Edit Product"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p)}
                            className="p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50"
                            title="Delete Product"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
