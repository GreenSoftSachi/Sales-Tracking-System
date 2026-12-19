"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { BeatPlan, Dealer, Product, Rep } from "@/lib/types";

interface RepExtrasProps {
  rep: Rep;
  mode: "beats" | "orders" | "more";
  onMessage: (ok: boolean, title: string, details: string) => void;
}

export function RepExtras({ rep, mode, onMessage }: RepExtrasProps) {
  const [beats, setBeats] = useState<BeatPlan[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [myVisitsToday, setMyVisitsToday] = useState(0);
  const [myOrdersTotal, setMyOrdersTotal] = useState(0);

  // Order state
  const [orderDealerId, setOrderDealerId] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});

  // Collection state
  const [colDealerId, setColDealerId] = useState("");
  const [colAmount, setColAmount] = useState("");
  const [colMethod, setColMethod] = useState<"cash" | "cheque" | "credit">("cash");
  const [colRef, setColRef] = useState("");

  // New Outlet state
  const [shopCode, setShopCode] = useState("");
  const [shopName, setShopName] = useState("");
  const [shopPhone, setShopPhone] = useState("");
  const [shopAddr, setShopAddr] = useState("");

  // Expense state
  const [expCat, setExpCat] = useState("petrol");
  const [expAmt, setExpAmt] = useState("");
  const [expDesc, setExpDesc] = useState("");

  // Leave state
  const [leaveDate, setLeaveDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [leaveReason, setLeaveReason] = useState("");

  const loadData = useCallback(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const [bRes, dRes, pRes, sRes, oRes] = await Promise.all([
      supabase
        .from("beat_plans")
        .select("*, dealers(id, dealer_code, shop_name, address)")
        .eq("rep_id", rep.id)
        .eq("plan_date", today)
        .order("stop_order"),
      supabase.from("dealers").select("*").eq("is_active", true).order("shop_name"),
      supabase.from("products").select("*").eq("is_active", true).order("name"),
      supabase
        .from("scans")
        .select("id")
        .eq("rep_id", rep.id)
        .gte("scanned_at", `${today}T00:00:00.000Z`),
      supabase
        .from("orders")
        .select("total_amount")
        .eq("rep_id", rep.id),
    ]);
    if (bRes.data) setBeats(bRes.data as BeatPlan[]);
    if (dRes.data) setDealers(dRes.data as Dealer[]);
    if (pRes.data) setProducts(pRes.data as Product[]);
    if (sRes.data) setMyVisitsToday(sRes.data.length);
    if (oRes.data) {
      setMyOrdersTotal(
        oRes.data.reduce((s, r) => s + Number(r.total_amount ?? 0), 0)
      );
    }
  }, [rep.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitOrder = async () => {
    if (!orderDealerId) {
      onMessage(false, "Select Shop", "Please select a dealer/shop first.");
      return;
    }
    const items = products
      .filter((p) => (cart[p.id] ?? 0) > 0)
      .map((p) => ({
        product_id: p.id,
        product_name: p.name,
        qty: cart[p.id],
        unit_price: Number(p.unit_price),
        line_total: cart[p.id] * Number(p.unit_price),
      }));
    if (items.length === 0) {
      onMessage(false, "Empty Order", "Enter quantity for at least 1 product.");
      return;
    }
    const total = items.reduce((s, i) => s + i.line_total, 0);
    const orderNo = `ORD-${Date.now().toString().slice(-6)}`;

    const { data: order, error } = await supabase
      .from("orders")
      .insert({
        order_no: orderNo,
        rep_id: rep.id,
        dealer_id: orderDealerId,
        total_amount: total,
        status: "pending",
      })
      .select()
      .single();

    if (error || !order) {
      onMessage(false, "Order Failed", error?.message ?? "Could not save order.");
      return;
    }

    await supabase.from("order_items").insert(
      items.map((i) => ({ ...i, order_id: order.id }))
    );

    setCart({});
    onMessage(true, `Order ${orderNo} Placed!`, `Total: Rs. ${total.toLocaleString()}`);
    loadData();
  };

  const submitCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colDealerId || !colAmount) return;
    const { error } = await supabase.from("collections").insert({
      rep_id: rep.id,
      dealer_id: colDealerId,
      amount: parseFloat(colAmount),
      method: colMethod,
      reference_no: colRef.trim() || null,
    });
    if (error) {
      onMessage(false, "Collection Error", error.message);
      return;
    }
    setColAmount("");
    setColRef("");
    onMessage(true, "Payment Recorded!", `Rs. ${colAmount} (${colMethod.toUpperCase()})`);
  };

  const submitNewOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { error } = await supabase.from("dealers").insert({
          dealer_code: shopCode.trim().toUpperCase(),
          shop_name: shopName.trim(),
          phone: shopPhone.trim() || null,
          address: shopAddr.trim() || null,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          geofence_radius_m: 25,
        });
        if (error) {
          onMessage(false, "Outlet Error", error.message);
          return;
        }
        setShopCode("");
        setShopName("");
        setShopPhone("");
        setShopAddr("");
        onMessage(true, "New Outlet Registered!", "Saved with your current GPS location.");
        loadData();
      },
      () => onMessage(false, "GPS Needed", "Turn ON GPS to register a new outlet.")
    );
  };

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from("expenses").insert({
      rep_id: rep.id,
      category: expCat,
      amount: parseFloat(expAmt) || 0,
      description: expDesc.trim() || null,
    });
    if (error) {
      onMessage(false, "Expense Error", error.message);
      return;
    }
    setExpAmt("");
    setExpDesc("");
    onMessage(true, "Expense Submitted!", "Pending Admin approval.");
  };

  const submitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from("leaves").insert({
      rep_id: rep.id,
      leave_date: leaveDate,
      reason: leaveReason.trim() || null,
    });
    if (error) {
      onMessage(false, "Leave Error", error.message);
      return;
    }
    setLeaveReason("");
    onMessage(true, "Leave Requested!", `For ${leaveDate} — pending approval.`);
  };

  if (mode === "beats") {
    return (
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
        <h3 className="font-bold text-sm text-slate-900">Today&apos;s Beat Plan</h3>
        {beats.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No outlets assigned for today yet.
          </p>
        ) : (
          <div className="space-y-2">
            {beats.map((b) => (
              <div
                key={b.id}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3"
              >
                <span className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {b.stop_order}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {b.dealers?.shop_name ?? "Outlet"}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {b.dealers?.address ?? b.notes ?? ""}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (mode === "orders") {
    return (
      <div className="space-y-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
          <h3 className="font-bold text-sm text-slate-900">Place Sales Order</h3>
          <select
            value={orderDealerId}
            onChange={(e) => setOrderDealerId(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white"
          >
            <option value="">Select Shop</option>
            {dealers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shop_name}
              </option>
            ))}
          </select>

          <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
            {products.map((p) => (
              <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{p.name}</p>
                  <p className="text-[11px] text-slate-500">
                    Rs. {Number(p.unit_price).toLocaleString()} • Stock: {p.stock_qty}
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  value={cart[p.id] ?? 0}
                  onChange={(e) =>
                    setCart({ ...cart, [p.id]: parseInt(e.target.value, 10) || 0 })
                  }
                  className="w-16 px-2 py-1 border border-slate-200 rounded-lg text-xs text-center"
                />
              </div>
            ))}
          </div>

          <button
            onClick={submitOrder}
            className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold"
          >
            Submit Order
          </button>
        </div>

        <form
          onSubmit={submitCollection}
          className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5"
        >
          <h3 className="font-bold text-sm text-slate-900">Record Payment / Collection</h3>
          <select
            required
            value={colDealerId}
            onChange={(e) => setColDealerId(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white"
          >
            <option value="">Select Shop</option>
            {dealers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shop_name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              type="number"
              step="any"
              placeholder="Amount (Rs.)"
              value={colAmount}
              onChange={(e) => setColAmount(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-xl text-sm"
            />
            <select
              value={colMethod}
              onChange={(e) => setColMethod(e.target.value as "cash" | "cheque" | "credit")}
              className="px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white"
            >
              <option value="cash">Cash</option>
              <option value="cheque">Cheque</option>
              <option value="credit">Credit</option>
            </select>
          </div>
          <input
            placeholder="Cheque / Ref No (optional)"
            value={colRef}
            onChange={(e) => setColRef(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm"
          />
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold"
          >
            Save Payment
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Personal Summary */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 grid grid-cols-2 gap-3 text-center">
        <div className="p-3 rounded-xl bg-emerald-50">
          <p className="text-[11px] text-emerald-700 font-medium">My Scans Today</p>
          <p className="text-xl font-bold text-emerald-900">{myVisitsToday}</p>
        </div>
        <div className="p-3 rounded-xl bg-blue-50">
          <p className="text-[11px] text-blue-700 font-medium">My Total Orders</p>
          <p className="text-lg font-bold text-blue-900">
            Rs. {myOrdersTotal.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Register New Outlet */}
      <form
        onSubmit={submitNewOutlet}
        className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5"
      >
        <h3 className="font-bold text-sm text-slate-900">Register New Outlet (GPS)</h3>
        <div className="grid grid-cols-2 gap-2">
          <input
            required
            placeholder="Code (e.g. DLR-099)"
            value={shopCode}
            onChange={(e) => setShopCode(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
          />
          <input
            required
            placeholder="Shop Name"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
          />
        </div>
        <input
          placeholder="Phone"
          value={shopPhone}
          onChange={(e) => setShopPhone(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <input
          placeholder="Address"
          value={shopAddr}
          onChange={(e) => setShopAddr(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <button type="submit" className="w-full py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">
          Save Outlet at Current GPS
        </button>
      </form>

      {/* Expense Claim */}
      <form
        onSubmit={submitExpense}
        className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5"
      >
        <h3 className="font-bold text-sm text-slate-900">Expense Claim</h3>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={expCat}
            onChange={(e) => setExpCat(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white"
          >
            <option value="petrol">Petrol / Fuel</option>
            <option value="food">Food / Meals</option>
            <option value="other">Other</option>
          </select>
          <input
            required
            type="number"
            placeholder="Amount (Rs.)"
            value={expAmt}
            onChange={(e) => setExpAmt(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
          />
        </div>
        <input
          placeholder="Bill description"
          value={expDesc}
          onChange={(e) => setExpDesc(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <button type="submit" className="w-full py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold">
          Submit Claim
        </button>
      </form>

      {/* Leave Request */}
      <form
        onSubmit={submitLeave}
        className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5"
      >
        <h3 className="font-bold text-sm text-slate-900">Request Leave</h3>
        <input
          type="date"
          required
          value={leaveDate}
          onChange={(e) => setLeaveDate(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <input
          placeholder="Reason"
          value={leaveReason}
          onChange={(e) => setLeaveReason(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <button type="submit" className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
          Request Leave
        </button>
      </form>
    </div>
  );
}
