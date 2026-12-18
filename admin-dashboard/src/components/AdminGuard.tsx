"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";

export function AdminGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isRepRoute = pathname?.startsWith("/rep");

  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isRepRoute) {
      setChecking(false);
      return;
    }

    fetch("/api/admin-auth")
      .then((r) => r.json())
      .then((d) => setAuthenticated(Boolean(d.authenticated)))
      .catch(() => setAuthenticated(false))
      .finally(() => setChecking(false));
  }, [isRepRoute]);

  if (isRepRoute) {
    return <>{children}</>;
  }

  if (checking) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Checking admin session...
      </div>
    );
  }

  if (!authenticated) {
    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setSubmitting(true);
      setError("");

      const res = await fetch("/api/admin-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      setSubmitting(false);
      if (res.ok) {
        setAuthenticated(true);
      } else {
        setError("Incorrect password. Please try again.");
      }
    };

    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-100 p-4">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-sm bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-lg text-slate-900">
                Admin Dashboard
              </h1>
              <p className="text-xs text-slate-500">
                Enter Admin Password to continue
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              autoFocus
              placeholder="••••••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm"
            />
          </div>

          {error && <p className="text-xs text-rose-600 font-medium">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            {submitting ? "Verifying..." : "Unlock Dashboard"}
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
