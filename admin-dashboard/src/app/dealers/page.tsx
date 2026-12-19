"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, Pencil, Plus, Printer, QrCode, Store, Trash2 } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Dealer } from "@/lib/types";

export default function DealersPage() {
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [selectedDealer, setSelectedDealer] = useState<Dealer | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [form, setForm] = useState({
    dealer_code: "",
    shop_name: "",
    owner_name: "",
    phone: "",
    address: "",
    latitude: "",
    longitude: "",
    geofence_radius_m: "25",
    credit_limit: "0",
    outstanding_balance: "0",
  });

  const loadDealers = useCallback(async () => {
    const role = localStorage.getItem("fieldtrack_dashboard_role") ?? "viewer";
    setIsAdmin(role === "admin");

    if (!isSupabaseConfigured) return;
    const { data } = await supabase
      .from("dealers")
      .select("*")
      .order("created_at", { ascending: false });
    if (data) setDealers(data as Dealer[]);
  }, []);

  useEffect(() => {
    loadDealers();
  }, [loadDealers]);

  const openQrModal = async (dealer: Dealer) => {
    setSelectedDealer(dealer);
    const url = await QRCode.toDataURL(dealer.qr_token, {
      width: 320,
      margin: 2,
    });
    setQrDataUrl(url);
  };

  const resetForm = () => {
    setEditingId(null);
    setForm({
      dealer_code: "",
      shop_name: "",
      owner_name: "",
      phone: "",
      address: "",
      latitude: "",
      longitude: "",
      geofence_radius_m: "25",
      credit_limit: "0",
      outstanding_balance: "0",
    });
    setShowForm(false);
  };

  const startEdit = (d: Dealer) => {
    setEditingId(d.id);
    setForm({
      dealer_code: d.dealer_code,
      shop_name: d.shop_name,
      owner_name: d.owner_name ?? "",
      phone: d.phone ?? "",
      address: d.address ?? "",
      latitude: d.latitude != null ? String(d.latitude) : "",
      longitude: d.longitude != null ? String(d.longitude) : "",
      geofence_radius_m: String(d.geofence_radius_m ?? 25),
      credit_limit: String(d.credit_limit ?? 0),
      outstanding_balance: String(d.outstanding_balance ?? 0),
    });
    setShowForm(true);
  };

  const handleDeleteDealer = async (d: Dealer) => {
    if (!window.confirm(`Delete dealer "${d.shop_name}"? This also deletes its scan history.`)) {
      return;
    }
    const { error } = await supabase.from("dealers").delete().eq("id", d.id);
    if (error) {
      alert("Error deleting dealer: " + error.message);
      return;
    }
    loadDealers();
  };

  const handleSaveDealer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) return;

    const payload = {
      dealer_code: form.dealer_code.trim(),
      shop_name: form.shop_name.trim(),
      owner_name: form.owner_name.trim() || null,
      phone: form.phone.trim() || null,
      address: form.address.trim() || null,
      latitude: form.latitude ? parseFloat(form.latitude) : null,
      longitude: form.longitude ? parseFloat(form.longitude) : null,
      geofence_radius_m: parseInt(form.geofence_radius_m, 10) || 25,
      credit_limit: parseFloat(form.credit_limit) || 0,
      outstanding_balance: parseFloat(form.outstanding_balance) || 0,
    };

    const { error } = editingId
      ? await supabase.from("dealers").update(payload).eq("id", editingId)
      : await supabase.from("dealers").insert(payload);

    if (error) {
      alert("Error saving dealer: " + error.message);
      return;
    }

    resetForm();
    loadDealers();
  };

  const downloadQr = () => {
    if (!qrDataUrl || !selectedDealer) return;
    const a = document.createElement("a");
    a.href = qrDataUrl;
    a.download = `${selectedDealer.dealer_code}-${selectedDealer.shop_name}.png`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Dealers & QR Codes
          </h2>
          <p className="text-sm text-slate-500">
            Manage shops, set 25m GPS geofence coordinates, and print unique QR
            codes
          </p>
        </div>

        {isAdmin && (
          <button
            onClick={() => {
              if (showForm && !editingId) {
                resetForm();
              } else {
                setEditingId(null);
                setShowForm(true);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            <Plus className="w-4 h-4" />
            Add Dealer / Shop
          </button>
        )}
      </div>

      {showForm && isAdmin && (
        <form
          onSubmit={handleSaveDealer}
          className="no-print bg-white p-5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Dealer Code *
            </label>
            <input
              required
              placeholder="DLR-003"
              value={form.dealer_code}
              onChange={(e) =>
                setForm({ ...form, dealer_code: e.target.value })
              }
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Shop Name *
            </label>
            <input
              required
              placeholder="Raja Stores"
              value={form.shop_name}
              onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Owner Name
            </label>
            <input
              placeholder="Raja Perera"
              value={form.owner_name}
              onChange={(e) => setForm({ ...form, owner_name: e.target.value })}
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
              Address
            </label>
            <input
              placeholder="No 10, Main St, Negombo"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Latitude
              </label>
              <input
                type="number"
                step="any"
                placeholder="Auto"
                value={form.latitude}
                onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                className="w-full px-2 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Longitude
              </label>
              <input
                type="number"
                step="any"
                placeholder="Auto"
                value={form.longitude}
                onChange={(e) =>
                  setForm({ ...form, longitude: e.target.value })
                }
                className="w-full px-2 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Radius (m)
              </label>
              <input
                type="number"
                value={form.geofence_radius_m}
                onChange={(e) =>
                  setForm({ ...form, geofence_radius_m: e.target.value })
                }
                className="w-full px-2 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 rounded-lg border border-slate-200 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium"
            >
              {editingId ? "Update Dealer" : "Save Dealer & Generate QR"}
            </button>
          </div>
        </form>
      )}

      {/* Dealers Table */}
      <div className="no-print bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Dealer Code</th>
                <th className="px-4 py-3">Shop & Owner</th>
                <th className="px-4 py-3">Address</th>
                <th className="px-4 py-3">Geofence</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dealers.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-medium">
                    {d.dealer_code}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 flex items-center gap-1.5">
                      <Store className="w-4 h-4 text-blue-600" />
                      {d.shop_name}
                    </div>
                    <div className="text-xs text-slate-500">
                      {d.owner_name ?? "-"} • {d.phone ?? "-"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {d.address ?? "-"}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>
                      {d.latitude && d.longitude
                        ? `${d.latitude.toFixed(4)}, ${d.longitude.toFixed(4)} (${d.geofence_radius_m}m)`
                        : `Auto on 1st scan (${d.geofence_radius_m}m)`}
                    </div>
                    {(d.credit_limit || d.outstanding_balance) ? (
                      <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                        Limit: Rs.{Number(d.credit_limit ?? 0).toLocaleString()} • Due: Rs.{Number(d.outstanding_balance ?? 0).toLocaleString()}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => openQrModal(d)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        QR
                      </button>
                      {isAdmin && (
                        <>
                          <button
                            onClick={() => startEdit(d)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            title="Edit Dealer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteDealer(d)}
                            className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                            title="Delete Dealer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {dealers.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No dealers found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Printable QR Modal */}
      {selectedDealer && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 text-center space-y-4 shadow-xl">
            <div className="border-2 border-dashed border-slate-300 rounded-xl p-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
                Official Shop Check-in QR
              </p>
              <h3 className="text-xl font-bold text-slate-900">
                {selectedDealer.shop_name}
              </h3>
              <p className="text-xs text-slate-500">
                {selectedDealer.dealer_code} •{" "}
                {selectedDealer.owner_name ?? ""}
              </p>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={selectedDealer.shop_name}
                  className="mx-auto w-56 h-56"
                />
              )}
              <p className="text-[11px] font-mono text-slate-400">
                {selectedDealer.qr_token}
              </p>
            </div>

            <div className="no-print flex items-center justify-center gap-2">
              <button
                onClick={downloadQr}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Card
              </button>
              <button
                onClick={() => setSelectedDealer(null)}
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
