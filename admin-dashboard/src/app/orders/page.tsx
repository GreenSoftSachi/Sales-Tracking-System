"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Package, Plus, Printer, ShoppingCart, Wallet, X } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Collection, Order, Product } from "@/lib/types";

export default function OrdersPage() {
  const [tab, setTab] = useState<"orders" | "collections" | "products">("orders");
  const [orders, setOrders] = useState<Order[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);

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

    const [oRes, cRes, pRes] = await Promise.all([
      supabase
        .from("orders")
        .select("*, reps(id, full_name, employee_code), dealers(id, dealer_code, shop_name)")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("collections")
        .select("*, reps(id, full_name, employee_code), dealers(id, dealer_code, shop_name)")
        .order("collected_at", { ascending: false })
        .limit(100),
      supabase.from("products").select("*").order("name"),
    ]);

    if (oRes.data) setOrders(oRes.data as Order[]);
    if (cRes.data) setCollections(cRes.data as Collection[]);
    if (pRes.data) setProducts(pRes.data as Product[]);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const setOrderStatus = async (id: string, status: "approved" | "rejected") => {
    await supabase.from("orders").update({ status }).eq("id", id);
    loadAll();
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from("products").insert({
      sku: pForm.sku.trim().toUpperCase(),
      name: pForm.name.trim(),
      unit_price: parseFloat(pForm.unit_price) || 0,
      stock_qty: parseInt(pForm.stock_qty, 10) || 0,
    });
    if (error) {
      alert("Error adding product: " + error.message);
      return;
    }
    setPForm({ sku: "", name: "", unit_price: "", stock_qty: "" });
    loadAll();
  };

  const totalCash = collections
    .filter((c) => c.method === "cash")
    .reduce((sum, c) => sum + Number(c.amount), 0);
  const totalCheque = collections
    .filter((c) => c.method === "cheque")
    .reduce((sum, c) => sum + Number(c.amount), 0);
  const totalCredit = collections
    .filter((c) => c.method === "credit")
    .reduce((sum, c) => sum + Number(c.amount), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Orders, Collections & Catalog
          </h2>
          <p className="text-sm text-slate-500">
            Approve field orders, track cash/cheque/credit collections & manage
            products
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
      <div className="no-print flex gap-2 bg-slate-100 p-1 rounded-xl w-fit text-xs font-semibold">
        <button
          onClick={() => setTab("orders")}
          className={`px-4 py-2 rounded-lg flex items-center gap-1.5 ${
            tab === "orders" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
          }`}
        >
          <ShoppingCart className="w-3.5 h-3.5" /> Orders ({orders.length})
        </button>
        <button
          onClick={() => setTab("collections")}
          className={`px-4 py-2 rounded-lg flex items-center gap-1.5 ${
            tab === "collections" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
          }`}
        >
          <Wallet className="w-3.5 h-3.5" /> Collections ({collections.length})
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
                {orders.map((o) => (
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
                            onClick={() => setOrderStatus(o.id, "approved")}
                            className="p-1.5 rounded bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                            title="Approve"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setOrderStatus(o.id, "rejected")}
                            className="p-1.5 rounded bg-rose-100 text-rose-800 hover:bg-rose-200"
                            title="Reject"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No field orders yet.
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
              <p className="text-xs text-slate-500">Credit Recorded</p>
              <p className="text-xl font-bold text-amber-700 mt-1">
                Rs. {totalCredit.toLocaleString()}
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
                {collections.map((c) => (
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
                {collections.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No collections recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Products Catalog Tab */}
      {tab === "products" && (
        <div className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={handleAddProduct}
              className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3"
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
                placeholder="Unit Price (Rs.)"
                value={pForm.unit_price}
                onChange={(e) => setPForm({ ...pForm, unit_price: e.target.value })}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium"
              >
                <Plus className="w-4 h-4" /> Add Product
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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono font-semibold">{p.sku}</td>
                    <td className="px-4 py-3 font-medium">{p.name}</td>
                    <td className="px-4 py-3">{Number(p.unit_price).toLocaleString()}</td>
                    <td className="px-4 py-3">{p.stock_qty}</td>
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
