"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudOff,
  LogOut,
  MapPin,
  Navigation,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Store,
  XCircle,
} from "lucide-react";
import { RepExtras } from "@/components/RepExtras";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { Rep } from "@/lib/types";

interface ScanFeedback {
  ok: boolean;
  title: string;
  details: string;
}

interface ActiveVisit {
  shop_name: string;
  dealer_code: string;
  qr_token: string;
  anchor_lat: number;
  anchor_lng: number;
  radius_m: number;
  checked_in_at: string;
}

const OFFLINE_QUEUE_KEY = "fieldtrack_offline_queue";

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function RepMobileWebPage() {
  const [rep, setRep] = useState<Rep | null>(null);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [empCodeInput, setEmpCodeInput] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [fullNameInput, setFullNameInput] = useState("");
  const [phoneInput, setPhoneInput] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [loginError, setLoginError] = useState("");
  const [signupSuccess, setSignupSuccess] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [checkType, setCheckType] = useState<"check_in" | "check_out">("check_in");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [lastPing, setLastPing] = useState<string | null>(null);

  const [activeVisit, setActiveVisit] = useState<ActiveVisit | null>(null);
  const [liveDistanceM, setLiveDistanceM] = useState<number | null>(null);
  const [gpsEnabled, setGpsEnabled] = useState<boolean>(true);
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string | null>(null);
  const [offlineCount, setOfflineCount] = useState<number>(0);
  const [repTab, setRepTab] = useState<"scan" | "beats" | "orders" | "more">("scan");

  const [checkDisplay, setCheckDisplay] = useState(false);
  const [checkStock, setCheckStock] = useState(false);
  const [checkOrder, setCheckOrder] = useState(false);
  const [visitNotes, setVisitNotes] = useState("");

  const scannerRef = useRef<unknown>(null);
  const watchIdRef = useRef<number | null>(null);
  const autoCheckoutTriggeredRef = useRef(false);

  const loadOfflineCount = useCallback(() => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      const list = raw ? (JSON.parse(raw) as unknown[]) : [];
      setOfflineCount(list.length);
    } catch {
      setOfflineCount(0);
    }
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (!raw) return;
      const queue = JSON.parse(raw) as Record<string, unknown>[];
      if (queue.length === 0) return;

      const remaining: Record<string, unknown>[] = [];
      let synced = 0;

      for (const item of queue) {
        const { error } = await supabase.rpc("record_qr_scan", item);
        if (error) {
          remaining.push(item);
        } else {
          synced++;
        }
      }

      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
      setOfflineCount(remaining.length);

      if (synced > 0) {
        setFeedback({
          ok: true,
          title: `Synced ${synced} Offline Scan(s)`,
          details: "Saved offline visits have been uploaded to the live dashboard.",
        });
      }
    } catch {
      // ignore if still offline
    }
  }, []);

  useEffect(() => {
    const savedRemember = localStorage.getItem("fieldtrack_remember_creds");
    if (savedRemember) {
      try {
        const creds = JSON.parse(savedRemember) as { code: string; pin: string };
        setEmpCodeInput(creds.code ?? "");
        setPinInput(creds.pin ?? "");
        setRememberMe(true);
      } catch {
        localStorage.removeItem("fieldtrack_remember_creds");
      }
    }

    const saved = localStorage.getItem("fieldtrack_rep");
    if (saved) {
      try {
        setRep(JSON.parse(saved) as Rep);
      } catch {
        localStorage.removeItem("fieldtrack_rep");
      }
    }
    const savedVisit = localStorage.getItem("fieldtrack_active_visit");
    if (savedVisit) {
      try {
        setActiveVisit(JSON.parse(savedVisit) as ActiveVisit);
      } catch {
        localStorage.removeItem("fieldtrack_active_visit");
      }
    }
    loadOfflineCount();
    syncOfflineQueue();

    const handleOnline = () => syncOfflineQueue();
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [loadOfflineCount, syncOfflineQueue]);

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
        // ignore
      }
    }
    scannerRef.current = null;
    setScanning(false);
  }, []);

  const clearGeoWatch = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopScanner();
      clearGeoWatch();
    };
  }, [stopScanner, clearGeoWatch]);

  const enqueueOffline = (payload: Record<string, unknown>) => {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    const list = raw ? (JSON.parse(raw) as Record<string, unknown>[]) : [];
    list.push(payload);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list));
    setOfflineCount(list.length);
  };

  // Continuous GPS-Always-ON & 25m Auto-Exit Monitor
  useEffect(() => {
    clearGeoWatch();
    if (!rep) return;

    if (!navigator.geolocation) {
      setGpsEnabled(false);
      setGpsErrorMsg("GPS/Location is not supported by this browser.");
      return;
    }

    autoCheckoutTriggeredRef.current = false;

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        setGpsEnabled(true);
        setGpsErrorMsg(null);

        if (!activeVisit) {
          setLiveDistanceM(null);
          return;
        }

        const dist = haversineMeters(
          activeVisit.anchor_lat,
          activeVisit.anchor_lng,
          pos.coords.latitude,
          pos.coords.longitude
        );
        setLiveDistanceM(Math.round(dist));

        if (dist > activeVisit.radius_m && !autoCheckoutTriggeredRef.current) {
          autoCheckoutTriggeredRef.current = true;

          const exitPayload = {
            p_qr_token: activeVisit.qr_token,
            p_rep_id: rep.id,
            p_latitude: pos.coords.latitude,
            p_longitude: pos.coords.longitude,
            p_accuracy_m: pos.coords.accuracy,
            p_is_mock_location: false,
            p_check_type: "check_out",
            p_device_info: "mobile-web-auto-exit",
            p_notes: `Auto exited shop (${Math.round(dist)}m > ${activeVisit.radius_m}m)`,
          };

          if (navigator.onLine) {
            const { error } = await supabase.rpc("record_qr_scan", exitPayload);
            if (error) {
              enqueueOffline({
                ...exitPayload,
                p_offline_recorded_at: new Date().toISOString(),
              });
            }
          } else {
            enqueueOffline({
              ...exitPayload,
              p_offline_recorded_at: new Date().toISOString(),
            });
          }

          localStorage.removeItem("fieldtrack_active_visit");
          setActiveVisit(null);
          setLiveDistanceM(null);

          if (navigator.vibrate) {
            navigator.vibrate([250, 100, 250]);
          }

          setFeedback({
            ok: false,
            title: `Exited Shop: ${activeVisit.shop_name}`,
            details: `Moved ${Math.round(dist)}m away (limit ${activeVisit.radius_m}m). Auto Check-Out recorded at ${new Date().toLocaleTimeString()}.`,
          });
        }
      },
      (err) => {
        setGpsEnabled(false);
        setGpsErrorMsg(
          err.code === 1
            ? "Location permission denied. Enable Location in browser settings."
            : "GPS signal is OFF. Please turn ON your phone's Location/GPS."
        );
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
    );

    return () => {
      clearGeoWatch();
    };
  }, [rep, activeVisit, clearGeoWatch]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = empCodeInput.trim().toUpperCase();
    const pin = pinInput.trim();
    if (!code) return;
    if (!isSupabaseConfigured) {
      setLoginError("Supabase is not configured.");
      return;
    }

    setLoggingIn(true);
    setLoginError("");
    setSignupSuccess("");

    if (authMode === "signup") {
      if (!fullNameInput.trim() || !pin) {
        setLoggingIn(false);
        setLoginError("Please enter Full Name, ETF Number, and 4-digit PIN.");
        return;
      }
      const { error } = await supabase.from("reps").insert({
        employee_code: code,
        full_name: fullNameInput.trim(),
        phone: phoneInput.trim() || null,
        pin,
        is_active: false, // Pending Admin approval
      });
      setLoggingIn(false);
      if (error) {
        setLoginError(
          error.message.includes("duplicate")
            ? "This ETF Number is already registered."
            : error.message
        );
        return;
      }
      setAuthMode("signin");
      setSignupSuccess(
        `Registered! ETF ${code} is pending Admin approval in the Dashboard.`
      );
      return;
    }

    const { data, error } = await supabase
      .from("reps")
      .select("*")
      .eq("employee_code", code)
      .maybeSingle();

    setLoggingIn(false);

    if (error || !data) {
      setLoginError("ETF Number not found. Please Sign Up first.");
      return;
    }
    if (!data.is_active) {
      setLoginError("Account pending Admin approval. Contact your manager.");
      return;
    }
    if (data.pin && data.pin !== pin) {
      setLoginError("Incorrect PIN.");
      return;
    }

    if (rememberMe) {
      localStorage.setItem(
        "fieldtrack_remember_creds",
        JSON.stringify({ code, pin })
      );
      localStorage.setItem("fieldtrack_rep", JSON.stringify(data));
    } else {
      localStorage.removeItem("fieldtrack_remember_creds");
      localStorage.removeItem("fieldtrack_rep");
    }
    setRep(data as Rep);
  };

  const handleForgotPin = async () => {
    const code = empCodeInput.trim().toUpperCase();
    if (!code) {
      setLoginError("Enter your ETF Number first, then tap Forgot PIN.");
      return;
    }
    setLoginError("");
    setSignupSuccess("");
    const { error } = await supabase
      .from("reps")
      .update({
        pin_reset_requested: true,
        pin_reset_requested_at: new Date().toISOString(),
      })
      .eq("employee_code", code);
    if (error) {
      setLoginError("Could not send request: " + error.message);
      return;
    }
    setSignupSuccess(
      `PIN reset request sent for ETF ${code}. Ask Admin to check Sales Reps & share your new PIN.`
    );
  };

  const handleLogout = () => {
    stopScanner();
    clearGeoWatch();
    localStorage.removeItem("fieldtrack_rep");
    localStorage.removeItem("fieldtrack_active_visit");
    setRep(null);
    setActiveVisit(null);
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
      setGpsEnabled(true);
      setGpsErrorMsg(null);

      const cleanToken = qrToken.trim();
      const checklistParts: string[] = [];
      if (checkDisplay) checklistParts.push("Display OK");
      if (checkStock) checklistParts.push("Stock Checked");
      if (checkOrder) checklistParts.push("Order Taken");
      if (visitNotes.trim()) checklistParts.push(visitNotes.trim());
      const combinedNotes = checklistParts.length > 0 ? checklistParts.join(" | ") : null;

      const payload: Record<string, unknown> = {
        p_qr_token: cleanToken,
        p_rep_id: rep.id,
        p_latitude: pos.coords.latitude,
        p_longitude: pos.coords.longitude,
        p_accuracy_m: pos.coords.accuracy,
        p_is_mock_location: false,
        p_check_type: checkType,
        p_device_info: "mobile-web",
        p_notes: combinedNotes,
      };

      // Offline mode: queue checkout of previous shop (if switching) + new scan
      if (!navigator.onLine) {
        if (
          checkType === "check_in" &&
          activeVisit &&
          activeVisit.qr_token !== cleanToken
        ) {
          enqueueOffline({
            p_qr_token: activeVisit.qr_token,
            p_rep_id: rep.id,
            p_latitude: pos.coords.latitude,
            p_longitude: pos.coords.longitude,
            p_accuracy_m: pos.coords.accuracy,
            p_is_mock_location: false,
            p_check_type: "check_out",
            p_device_info: "mobile-web-offline-switch",
            p_offline_recorded_at: new Date().toISOString(),
            p_notes: "Auto check-out (offline shop switch)",
          });
        }

        enqueueOffline({
          ...payload,
          p_offline_recorded_at: new Date().toISOString(),
        });

        if (checkType === "check_in") {
          const offlineVisit: ActiveVisit = {
            shop_name: cleanToken,
            dealer_code: "OFFLINE",
            qr_token: cleanToken,
            anchor_lat: pos.coords.latitude,
            anchor_lng: pos.coords.longitude,
            radius_m: 25,
            checked_in_at: new Date().toISOString(),
          };
          localStorage.setItem(
            "fieldtrack_active_visit",
            JSON.stringify(offlineVisit)
          );
          setActiveVisit(offlineVisit);
          setLiveDistanceM(0);
        } else {
          localStorage.removeItem("fieldtrack_active_visit");
          setActiveVisit(null);
          setLiveDistanceM(null);
        }

        setFeedback({
          ok: true,
          title: "Saved Offline (GPS Recorded)",
          details: `No mobile data. Scan & GPS (${pos.coords.latitude.toFixed(
            4
          )}, ${pos.coords.longitude.toFixed(4)}) saved and will auto-sync.`,
        });
        return;
      }

      const { data, error } = await supabase.rpc("record_qr_scan", payload);
      if (error) throw new Error(error.message);

      const timeStr = new Date(data.scanned_at).toLocaleString();
      const distText =
        data.distance_m != null ? `${Math.round(data.distance_m)}m away` : "N/A";

      const switchedFrom =
        checkType === "check_in" &&
        activeVisit &&
        activeVisit.qr_token !== (data.qr_token ?? cleanToken)
          ? activeVisit.shop_name
          : null;

      if (checkType === "check_in") {
        const visit: ActiveVisit = {
          shop_name: data.shop_name,
          dealer_code: data.dealer_code,
          qr_token: data.qr_token ?? cleanToken,
          anchor_lat: data.shop_latitude ?? pos.coords.latitude,
          anchor_lng: data.shop_longitude ?? pos.coords.longitude,
          radius_m: data.geofence_radius_m ?? 25,
          checked_in_at: data.scanned_at,
        };
        localStorage.setItem("fieldtrack_active_visit", JSON.stringify(visit));
        setActiveVisit(visit);
        setLiveDistanceM(0);
      } else {
        localStorage.removeItem("fieldtrack_active_visit");
        setActiveVisit(null);
        setLiveDistanceM(null);
      }

      setFeedback({
        ok: true,
        title: `Verified: ${data.shop_name}`,
        details: `${
          switchedFrom ? `Auto checked-out of ${switchedFrom}. ` : ""
        }Code: ${data.dealer_code} • ${timeStr} • ${distText} (${
          data.is_within_geofence ? "Within 25m Range" : "Out of Range"
        })`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Please turn ON Location/GPS and try again.";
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
    if (!gpsEnabled) {
      setFeedback({
        ok: false,
        title: "GPS is OFF",
        details: "Please turn ON your phone's Location/GPS before scanning.",
      });
      return;
    }

    setScanning(true);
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
          () => {}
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

  const recordAttendance = async (action: "start_day" | "end_day") => {
    if (!rep) return;
    setBusy(true);
    setFeedback(null);
    try {
      const pos = await getGpsPosition();
      const { error } = await supabase.from("attendance").insert({
        rep_id: rep.id,
        action,
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
      if (error) throw new Error(error.message);

      setFeedback({
        ok: true,
        title: action === "start_day" ? "Day Started!" : "Day Ended!",
        details: `Attendance recorded at ${new Date().toLocaleTimeString()} with GPS.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        title: "Attendance Failed",
        details: err instanceof Error ? err.message : "Could not record attendance.",
      });
    } finally {
      setBusy(false);
    }
  };

  const sendLiveLocationPing = async () => {
    if (!rep) return;
    setBusy(true);
    setFeedback(null);

    try {
      const pos = await getGpsPosition();
      setGpsEnabled(true);
      setGpsErrorMsg(null);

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
                Online/Offline QR & 25m Auto-Exit
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setAuthMode("signin");
                setLoginError("");
              }}
              className={`py-2 rounded-lg text-xs font-semibold ${
                authMode === "signin"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode("signup");
                setLoginError("");
                setSignupSuccess("");
              }}
              className={`py-2 rounded-lg text-xs font-semibold ${
                authMode === "signup"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600"
              }`}
            >
              New Rep Sign Up
            </button>
          </div>

          {authMode === "signup" && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Full Name *
                </label>
                <input
                  required
                  placeholder="Kasun Perera"
                  value={fullNameInput}
                  onChange={(e) => setFullNameInput(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Phone Number
                </label>
                <input
                  placeholder="0771234567"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              ETF Number *
            </label>
            <input
              required
              placeholder="e.g. 4521"
              value={empCodeInput}
              onChange={(e) => setEmpCodeInput(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm uppercase"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              PIN {authMode === "signup" ? "*" : "(if set)"}
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder="4-digit PIN"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm"
            />
          </div>

          {authMode === "signin" && (
            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Remember me
              </label>
              <button
                type="button"
                onClick={handleForgotPin}
                className="text-blue-600 font-medium hover:underline"
              >
                Forgot PIN?
              </button>
            </div>
          )}

          {signupSuccess && (
            <p className="text-xs text-emerald-700 font-medium bg-emerald-50 p-2.5 rounded-lg">
              {signupSuccess}
            </p>
          )}
          {loginError && (
            <p className="text-xs text-rose-600 font-medium">{loginError}</p>
          )}

          <button
            type="submit"
            disabled={loggingIn}
            className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            {loggingIn
              ? "Please wait..."
              : authMode === "signup"
              ? "Register Rep"
              : "Sign In"}
          </button>
        </form>
      </div>
    );
  }

  const handleSelfieUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !rep) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const size = 160;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        const dataUrl = canvas.toDataURL("image/jpeg", 0.65);
        const { error } = await supabase
          .from("reps")
          .update({ avatar_url: dataUrl })
          .eq("id", rep.id);

        if (error) {
          setFeedback({
            ok: false,
            title: "Selfie Upload Failed",
            details: error.message,
          });
          return;
        }

        const updated = { ...rep, avatar_url: dataUrl };
        setRep(updated);
        localStorage.setItem("fieldtrack_rep", JSON.stringify(updated));
        setFeedback({
          ok: true,
          title: "Selfie Updated!",
          details: "Your photo will now appear on the Admin Live Map.",
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="max-w-md mx-auto space-y-4 pb-10">
      {/* Header */}
      <div className="bg-slate-900 text-white p-4 rounded-2xl flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <label
            className="relative w-12 h-12 rounded-full bg-slate-700 border-2 border-emerald-400 overflow-hidden flex items-center justify-center shrink-0 cursor-pointer"
            title="Take / Update Selfie"
          >
            {rep.avatar_url ? (
              <img
                src={rep.avatar_url}
                alt={rep.full_name}
                className="w-full h-full object-cover"
              />
            ) : (
              <Camera className="w-5 h-5 text-emerald-300" />
            )}
            <input
              type="file"
              accept="image/*"
              capture="user"
              onChange={handleSelfieUpload}
              className="hidden"
            />
          </label>
          <div className="min-w-0">
            <p className="font-bold text-base truncate">{rep.full_name}</p>
            <div className="flex items-center gap-2 text-xs text-slate-300 mt-0.5">
              <span>ETF: {rep.employee_code}</span>
              <span>•</span>
              <span
                className={`inline-flex items-center gap-1 font-medium ${
                  gpsEnabled ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
                {gpsEnabled ? "GPS ON" : "GPS OFF"}
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-xs hover:bg-slate-700"
        >
          <LogOut className="w-3.5 h-3.5" />
          Logout
        </button>
      </div>

      {/* GPS Always-On Blocker Warning */}
      {!gpsEnabled && (
        <div className="p-4 rounded-2xl bg-rose-600 text-white flex items-start gap-3 shadow-md">
          <ShieldAlert className="w-6 h-6 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-sm">GPS / Location is OFF!</p>
            <p className="text-xs mt-0.5 opacity-95">
              {gpsErrorMsg ?? "Turn ON your phone GPS to continue working."}
            </p>
          </div>
        </div>
      )}

      {/* Offline Queue Banner */}
      {offlineCount > 0 && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs text-amber-900">
          <span className="flex items-center gap-2 font-medium">
            <CloudOff className="w-4 h-4 text-amber-600" />
            {offlineCount} offline scan(s) saved
          </span>
          <button
            onClick={syncOfflineQueue}
            className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold"
          >
            Sync Now
          </button>
        </div>
      )}

      {/* Active Visit 25m Geofence Monitor */}
      {activeVisit && (
        <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-blue-700">
              <Store className="w-4 h-4" /> Active Shop Visit
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
              {liveDistanceM != null
                ? `${liveDistanceM}m / ${activeVisit.radius_m}m`
                : `Limit: ${activeVisit.radius_m}m`}
            </span>
          </div>
          <p className="font-bold text-slate-900">{activeVisit.shop_name}</p>
          <p className="text-xs text-slate-600 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            Moving &gt;{activeVisit.radius_m}m away OR scanning another shop will auto check-out this shop.
          </p>
        </div>
      )}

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

      {/* Tab Switcher (Clean Rep View) */}
      <div className="grid grid-cols-4 gap-1 bg-slate-200/70 p-1 rounded-xl text-[11px] font-semibold">
        {(
          [
            ["scan", "Scan"],
            ["beats", "Beats"],
            ["orders", "Order/Pay"],
            ["more", "More"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setRepTab(val)}
            className={`py-2 rounded-lg transition ${
              repTab === val
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {repTab !== "scan" ? (
        <RepExtras
          rep={rep}
          mode={repTab}
          onMessage={(ok, title, details) => setFeedback({ ok, title, details })}
        />
      ) : (
      <>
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
            disabled={busy || !gpsEnabled}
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
          Works Online & Offline • GPS stays active & auto-syncs when online.
        </p>

        {/* Shop Visit Checklist & Notes */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <p className="text-xs font-semibold text-slate-700">
            Shop Visit Checklist (attached to next scan)
          </p>
          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            <label className="flex items-center gap-1.5 bg-slate-50 p-2 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={checkDisplay}
                onChange={(e) => setCheckDisplay(e.target.checked)}
              />
              Display
            </label>
            <label className="flex items-center gap-1.5 bg-slate-50 p-2 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={checkStock}
                onChange={(e) => setCheckStock(e.target.checked)}
              />
              Stock
            </label>
            <label className="flex items-center gap-1.5 bg-slate-50 p-2 rounded-lg border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={checkOrder}
                onChange={(e) => setCheckOrder(e.target.checked)}
              />
              Order
            </label>
          </div>
          <input
            type="text"
            placeholder="Optional visit notes..."
            value={visitNotes}
            onChange={(e) => setVisitNotes(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
        </div>
      </div>

      {/* Daily Attendance (Start Day / End Day) */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2">
        <p className="text-sm font-semibold text-slate-900">Daily Attendance</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => recordAttendance("start_day")}
            disabled={busy || !gpsEnabled}
            className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
          >
            Start Day
          </button>
          <button
            onClick={() => recordAttendance("end_day")}
            disabled={busy || !gpsEnabled}
            className="py-2.5 rounded-xl bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900 disabled:opacity-50"
          >
            End Day
          </button>
        </div>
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
          disabled={busy || !gpsEnabled}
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
      </>
      )}
    </div>
  );
}
