"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { RouteForceLogo } from "@/components/RouteForceLogo";

export function AdminGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isRepRoute = pathname === "/rep" || pathname?.startsWith("/rep/");

  const [checking, setChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [username, setUsername] = useState("");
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
      .then((d) => {
        setAuthenticated(Boolean(d.authenticated));
        if (d.authenticated && d.role) {
          localStorage.setItem("fieldtrack_dashboard_role", d.role);
          localStorage.setItem(
            "fieldtrack_dashboard_user",
            d.fullName ?? d.username ?? "User"
          );
          localStorage.setItem(
            "fieldtrack_dashboard_permissions",
            JSON.stringify(d.permissions ?? [])
          );
        }
      })
      .catch(() => setAuthenticated(false))
      .finally(() => setChecking(false));
  }, [isRepRoute]);

  if (isRepRoute) {
    return <>{children}</>;
  }

  if (checking) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Checking session...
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
        body: JSON.stringify({ username, password }),
      });

      const data = await res.json().catch(() => ({}));
      setSubmitting(false);
      if (res.ok && data.authenticated) {
        localStorage.setItem("fieldtrack_dashboard_role", data.role ?? "admin");
        localStorage.setItem(
          "fieldtrack_dashboard_user",
          data.fullName ?? data.username ?? "User"
        );
        localStorage.setItem(
          "fieldtrack_dashboard_permissions",
          JSON.stringify(data.permissions ?? [])
        );
        setAuthenticated(true);
      } else {
        setError(data.error ?? "Incorrect username or password.");
      }
    };

    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-slate-100 p-4">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-sm bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-3">
            <RouteForceLogo size={42} />
            <div>
              <h1 className="font-bold text-lg text-slate-900">RouteForce</h1>
              <p className="text-xs text-slate-500">
                Techsas International (Pvt) Ltd • Login
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Username (leave blank for Admin)
            </label>
            <input
              type="text"
              placeholder="admin"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Password *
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
            {submitting ? "Verifying..." : "Sign In"}
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
