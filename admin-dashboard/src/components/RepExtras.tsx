"use client";

import { useCallback, useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { BeatPlan, Dealer, Product, Rep } from "@/lib/types";

interface RepExtrasProps {
  rep: Rep;
  mode: "beats" | "orders" | "more";
  onMessage: (ok: boolean, title: string, details: string) => void;
}

export function RepExtras({ rep, mode, onMessage }: RepExtrasProps) {
  const [beats, setBeats] = useState<BeatPlan[]>([]);
  const [allDealers, setAllDealers] = useState<Dealer[]>([]);
  const [myDealers, setMyDealers] = useState<Dealer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [myVisitsToday, setMyVisitsToday] = useState(0);
  const [myOrdersTotal, setMyOrdersTotal] = useState(0);

  // Order & Collection state
  const [orderDealerId, setOrderDealerId] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [colDealerId, setColDealerId] = useState("");
  const [colAmount, setColAmount] = useState("");
  const [colMethod, setColMethod] = useState<
    "cash" | "cheque" | "bank_transfer" | "credit" | "pending"
  >("cash");
  const [colRef, setColRef] = useState("");

  // New Outlet state
  const [shopName, setShopName] = useState("");
  const [shopPhone, setShopPhone] = useState("");
  const [shopAddr, setShopAddr] = useState("");

  // Expense state (Other reason + Mandatory bill photo)
  const [expCat, setExpCat] = useState("petrol");
  const [expOtherReason, setExpOtherReason] = useState("");
  const [expAmt, setExpAmt] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [expPhotoDataUrl, setExpPhotoDataUrl] = useState<string | null>(null);

  // Leave state + WhatsApp
  const [leaveDate, setLeaveDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [leaveReason, setLeaveReason] = useState("");

  const loadData = useCallback(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const [bRes, dRes, pRes, sRes, oRes] = await Promise.all([
      supabase
        .from("beat_plans")
        .select("*, dealers(id, dealer_code, shop_name, address, latitude, longitude)")
        .eq("rep_id", rep.id)
        .eq("plan_date", today)
        .order("stop_order"),
      supabase
        .from("dealers")
        .select("*")
        .eq("is_active", true)
        .order("shop_name"),
      supabase.from("products").select("*").eq("is_active", true).order("name"),
      supabase
        .from("scans")
        .select("id")
        .eq("rep_id", rep.id)
        .gte("scanned_at", `${today}T00:00:00.000Z`),
      supabase.from("orders").select("total_amount").eq("rep_id", rep.id),
    ]);

    const beatRows = (bRes.data ?? []) as BeatPlan[];
    const dealersList = (dRes.data ?? []) as Dealer[];

    setBeats(beatRows);
    setAllDealers(dealersList);

    // Filter Rep's OWN shops only (assigned in beats OR created by this rep)
    const beatDealerIds = new Set(beatRows.map((b) => b.dealer_id));
    const own = dealersList.filter(
      (d) => beatDealerIds.has(d.id) || d.created_by_rep_id === rep.id
    );
    setMyDealers(own);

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

    await supabase
      .from("order_items")
      .insert(items.map((i) => ({ ...i, order_id: order.id })));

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

  // New Outlet with Duplicate Shop Name check + Auto DLR-0001 + Pending Approval
  const submitNewOutlet = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = shopName.trim();
    if (!cleanName) return;

    const { data: dup } = await supabase
      .from("dealers")
      .select("id, shop_name")
      .ilike("shop_name", cleanName)
      .maybeSingle();

    if (dup) {
      onMessage(
        false,
        "Duplicate Shop Name!",
        `"${dup.shop_name}" already exists in the system.`
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { data: nextCode } = await supabase.rpc("next_dealer_code");
        const dealerCode =
          (nextCode as string) || `DLR-${Date.now().toString().slice(-4)}`;

        const { error } = await supabase.from("dealers").insert({
          dealer_code: dealerCode,
          shop_name: cleanName,
          phone: shopPhone.trim() || null,
          address: shopAddr.trim() || null,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          geofence_radius_m: 20,
          created_by_rep_id: rep.id,
          approval_status: "pending",
          is_active: false, // Pending Admin Approval!
        });
        if (error) {
          onMessage(false, "Outlet Error", error.message);
          return;
        }
        setShopName("");
        setShopPhone("");
        setShopAddr("");
        onMessage(
          true,
          `Submitted (${dealerCode}) — Pending Approval`,
          "Saved with current GPS. Admin will approve it shortly."
        );
        loadData();
      },
      () => onMessage(false, "GPS Needed", "Turn ON GPS to register a new outlet.")
    );
  };

  const handleBillPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 500 / img.width);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setExpPhotoDataUrl(canvas.toDataURL("image/jpeg", 0.6));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expCat === "other" && !expOtherReason.trim()) {
      onMessage(false, "Reason Required", "Please enter the reason for 'Other' expense.");
      return;
    }
    if (!expPhotoDataUrl) {
      onMessage(false, "Bill Photo Required", "Please upload/capture the bill photo first.");
      return;
    }

    const finalDesc =
      expCat === "other"
        ? `Other: ${expOtherReason.trim()}${expDesc.trim() ? " | " + expDesc.trim() : ""}`
        : expDesc.trim() || null;

    const { error } = await supabase.from("expenses").insert({
      rep_id: rep.id,
      category: expCat,
      amount: parseFloat(expAmt) || 0,
      description: finalDesc,
      receipt_photo_url: expPhotoDataUrl,
    });
    if (error) {
      onMessage(false, "Expense Error", error.message);
      return;
    }
    setExpAmt("");
    setExpDesc("");
    setExpOtherReason("");
    setExpPhotoDataUrl(null);
    onMessage(true, "Expense Submitted!", "Bill photo attached. Pending Admin approval.");
  };

  // Leave Request -> DB + WhatsApp to Manager/Boss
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

    const waText = encodeURIComponent(
      `RouteForce Leave Request\nRep: ${rep.full_name} (ETF: ${rep.employee_code})\nDate: ${leaveDate}\nReason: ${leaveReason.trim() || "-"}`
    );
    window.open(`https://wa.me/?text=${waText}`, "_blank");

    setLeaveReason("");
    onMessage(true, "Leave Requested!", `For ${leaveDate} — WhatsApp opened for Manager/Boss.`);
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
            {allDealers.map((d) => (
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

        {/* Record Payment: ONLY THIS REP'S SHOPS! */}
        <form
          onSubmit={submitCollection}
          className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5"
        >
          <h3 className="font-bold text-sm text-slate-900">
            Record Payment (My Shops Only)
          </h3>
          <select
            required
            value={colDealerId}
            onChange={(e) => setColDealerId(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white"
          >
            <option value="">
              {myDealers.length === 0
                ? "No shops assigned/registered to you yet"
                : "Select Your Shop"}
            </option>
            {myDealers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shop_name} ({d.dealer_code})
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
              onChange={(e) =>
                setColMethod(
                  e.target.value as
                    | "cash"
                    | "cheque"
                    | "bank_transfer"
                    | "credit"
                    | "pending"
                )
              }
              className="px-3 py-2 border border-slate-200 rounded-xl text-sm bg-white"
            >
              <option value="cash">Cash</option>
              <option value="cheque">Cheque</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="credit">Credit</option>
              <option value="pending">Pending Payment</option>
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

      {/* Register New Outlet (Auto DLR-0001 + Duplicate Check) */}
      <form
        onSubmit={submitNewOutlet}
        className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5"
      >
        <h3 className="font-bold text-sm text-slate-900">
          Register New Dealer (Auto DLR-0001)
        </h3>
        <input
          required
          placeholder="Shop Name * (checked for duplicates)"
          value={shopName}
          onChange={(e) => setShopName(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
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
        <button
          type="submit"
          className="w-full py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
        >
          Save New Dealer at Current GPS
        </button>
      </form>

      {/* Expense Claim (Other Reason + Mandatory Bill Photo) */}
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
            placeholder="Amount (Rs.) *"
            value={expAmt}
            onChange={(e) => setExpAmt(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-xl text-xs"
          />
        </div>
        {expCat === "other" && (
          <input
            required
            placeholder="Enter reason for 'Other' expense *"
            value={expOtherReason}
            onChange={(e) => setExpOtherReason(e.target.value)}
            className="w-full px-3 py-2 border border-amber-300 bg-amber-50 rounded-xl text-xs"
          />
        )}
        <input
          placeholder="Optional notes"
          value={expDesc}
          onChange={(e) => setExpDesc(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <label className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
          <Camera className="w-4 h-4 text-amber-600" />
          {expPhotoDataUrl ? "Bill Photo Attached ✅ (Tap to change)" : "Upload / Capture Bill Photo *"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleBillPhoto}
            className="hidden"
          />
        </label>
        <button
          type="submit"
          className="w-full py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold"
        >
          Submit Expense Claim
        </button>
      </form>

      {/* Leave Request (Opens WhatsApp for Manager/Boss) */}
      <form
        onSubmit={submitLeave}
        className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2.5"
      >
        <h3 className="font-bold text-sm text-slate-900">
          Request Leave (Sends WhatsApp to Manager)
        </h3>
        <input
          type="date"
          required
          value={leaveDate}
          onChange={(e) => setLeaveDate(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <input
          required
          placeholder="Reason *"
          value={leaveReason}
          onChange={(e) => setLeaveReason(e.target.value)}
          className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
        />
        <button
          type="submit"
          className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          Submit Leave & Open WhatsApp
        </button>
      </form>
    </div>
  );
}
