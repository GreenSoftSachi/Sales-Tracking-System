"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  LogOut,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Rep } from "@/lib/types";

interface ScanFeedback {
  ok: boolean;
  title: string;
  details: string;
}

export default function RepMobileWebPage() {
  const [rep, setRep] = useState<Rep | null>(null);
  const [empCodeInput, setEmpCodeInput] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [checkType, setCheckType] = useState<"check_in" | "check_out">("check_in");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [lastPing, setLastPing] = useState<string | null>(null);

  const scannerRef = useRef<unknown>(null);

  useEffect(() => {
    const saved = localStorage.getItem("fieldtrack_rep");
    if (saved) {
      try {
        setRep(JSON.parse(saved) as Rep);
      } catch {
        localStorage.removeItem("fieldtrack_rep");
      }
    }
  }, []);

  const stopScanner = useCallback(async () => {
    const instance = scannerRef.current as {
      stop?: () => Promise<void>;
      clear?: () => void;
    } | null;
    if (instance?.stop) {
      try {
        await instance.stop();
        instance.clear?.();
      } catch {
        // ignore if already stopped
      }
    }
    scannerRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, [stopScanner]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = empCodeInput.trim().toUpperCase();
    if (!code) return;
    if (!isSupabaseConfigured) {
      setLoginError("Supabase is not configured.");
      return;
    }

    setLoggingIn(true);
    setLoginError("");

    const { data, error } = await supabase
      .from("reps")
      .select("*")
      .eq("employee_code", code)
      .eq("is_active", true)
      .maybeSingle();

    setLoggingIn(false);

    if (error || !data) {
      setLoginError("Invalid or inactive Employee Code (e.g. REP-001).");
      return;
    }

    localStorage.setItem("fieldtrack_rep", JSON.stringify(data));
    setRep(data as Rep);
  };

  const handleLogout = () => {
    stopScanner();
    localStorage.removeItem("fieldtrack_rep");
    setRep(null);
    setFeedback(null);
  };

  const getGpsPosition = (): Promise<GeolocationPosition> => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("GPS/Location is not supported by this browser."));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      });
    });
  };

  const submitQrToken = async (qrToken: string) => {
    if (!rep) return;
    setBusy(true);
    setFeedback(null);

    try {
      const pos = await getGpsPosition();
      const { data, error } = await supabase.rpc("record_qr_scan", {
        p_qr_token: qrToken.trim(),
        p_rep_id: rep.id,
        p_latitude: pos.coords.latitude,
        p_longitude: pos.coords.longitude,
        p_accuracy_m: pos.coords.accuracy,
        p_is_mock_location: false,
        p_check_type: checkType,
        p_device_info: "mobile-web",
      });

      if (error) throw new Error(error.message);

      const timeStr = new Date(data.scanned_at).toLocaleString();
      const distText =
        data.distance_m != null ? `${Math.round(data.distance_m)}m away` : "N/A";

      setFeedback({
        ok: true,
        title: `Verified: ${data.shop_name}`,
        details: `Code: ${data.dealer_code} • ${timeStr} • ${distText} (${
          data.is_within_geofence ? "Within Range" : "Out of Range"
        })`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Please allow Location access and try again.";
      setFeedback({
        ok: false,
        title: "Scan Failed",
        details: msg,
      });
    } finally {
      setBusy(false);
    }
  };

  const startScanner = async () => {
    setFeedback(null);
    setScanning(true);

    // Wait a tick for #qr-reader div to mount
    setTimeout(async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        const html5QrCode = new Html5Qrcode("qr-reader");
        scannerRef.current = html5QrCode;

        await html5QrCode.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          async (decodedText: string) => {
            await stopScanner();
            await submitQrToken(decodedText);
          },
          () => {
            // ignore scan frame misses
          }
        );
      } catch (err) {
        setScanning(false);
        setFeedback({
          ok: false,
          title: "Camera Error",
          details:
            err instanceof Error
              ? err.message
              : "Please allow Camera permission in your browser.",
        });
      }
    }, 100);
  };

  const sendLiveLocationPing = async () => {
    if (!rep) return;
    setBusy(true);
    setFeedback(null);

    try {
      const pos = await getGpsPosition();
      const { error } = await supabase.from("rep_locations").upsert({
        rep_id: rep.id,
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy_m: pos.coords.accuracy,
        is_mock_location: false,
        updated_at: new Date().toISOString(),
      });

      if (error) throw new Error(error.message);

      setLastPing(new Date().toLocaleTimeString());
      setFeedback({
        ok: true,
        title: "Live Location Updated",
        details: `GPS (${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(
          5
        )}) sent to Admin Map.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        title: "Location Error",
        details:
          err instanceof Error
            ? err.message
            : "Please turn ON Location/GPS and allow browser permission.",
      });
    } finally {
      setBusy(false);
    }
  };

  if (!rep) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <QrCode className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-bold text-lg text-slate-900">
                FieldTrack Rep
              </h1>
              <p className="text-xs text-slate-500">
                Mobile Web QR & Live Location
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Employee Code
            </label>
            <input
              required
              placeholder="REP-001"
              value={empCodeInput}
              onChange={(e) => setEmpCodeInput(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm uppercase"
            />
          </div>

          {loginError && (
            <p className="text-xs text-rose-600 font-medium">{loginError}</p>
          )}

          <button
            type="submit"
            disabled={loggingIn}
            className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            {loggingIn ? "Signing In..." : "Sign In"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto space-y-4 pb-10">
      {/* Header */}
      <div className="bg-slate-900 text-white p-4 rounded-2xl flex items-center justify-between">
        <div>
          <p className="font-bold text-base">{rep.full_name}</p>
          <p className="text-xs text-slate-300">{rep.employee_code}</p>
        </div>
        <button
          onClick={handleLogout}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-xs hover:bg-slate-700"
        >
          <LogOut className="w-3.5 h-3.5" />
          Logout
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-sm flex items-start gap-3 ${
            feedback.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900"
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          )}
          <div>
            <p className="font-semibold">{feedback.title}</p>
            <p className="text-xs mt-0.5 opacity-90">{feedback.details}</p>
          </div>
        </div>
      )}

      {/* Check-in / Check-out */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-4">
        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setCheckType("check_in")}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              checkType === "check_in"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600"
            }`}
          >
            Shop Check-In
          </button>
          <button
            type="button"
            onClick={() => setCheckType("check_out")}
            className={`py-2 rounded-lg text-xs font-semibold transition ${
              checkType === "check_out"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600"
            }`}
          >
            Shop Check-Out
          </button>
        </div>

        {!scanning ? (
          <button
            onClick={startScanner}
            disabled={busy}
            className="w-full py-4 rounded-xl bg-emerald-600 text-white font-bold text-base flex items-center justify-center gap-2 hover:bg-emerald-700 disabled:opacity-50"
          >
            <QrCode className="w-6 h-6" />
            {busy ? "Recording GPS & Scan..." : "SCAN SHOP QR CODE"}
          </button>
        ) : (
          <div className="space-y-3">
            <div
              id="qr-reader"
              className="w-full rounded-xl overflow-hidden border border-slate-200"
            />
            <button
              onClick={stopScanner}
              className="w-full py-2.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
            >
              Cancel Scanner
            </button>
          </div>
        )}

        <p className="text-[11px] text-center text-slate-500">
          GPS location & exact server time are captured automatically on scan.
        </p>
      </div>

      {/* Live Location Ping */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-blue-600" />
            <span className="text-sm font-semibold text-slate-900">
              Share Live Location
            </span>
          </div>
          {lastPing && (
            <span className="text-xs text-slate-500">Last: {lastPing}</span>
          )}
        </div>
        <button
          onClick={sendLiveLocationPing}
          disabled={busy}
          className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
        >
          {busy ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <Navigation className="w-4 h-4" />
          )}
          Send Live GPS Location Now
        </button>
      </div>
    </div>
  );
}
