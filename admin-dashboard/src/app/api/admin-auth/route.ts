import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const COOKIE_NAME = "fieldtrack_admin_session";
const EXPECTED_PASSWORD = process.env.ADMIN_PASSWORD ?? "Techsas@..2026#";

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ""
  );
}

export async function GET(req: NextRequest) {
  const raw = req.cookies.get(COOKIE_NAME)?.value;
  if (!raw) return NextResponse.json({ authenticated: false });

  try {
    if (raw === "valid") {
      return NextResponse.json({
        authenticated: true,
        role: "admin",
        username: "admin",
        fullName: "Administrator",
      });
    }
    const parsed = JSON.parse(decodeURIComponent(raw)) as {
      role: "admin" | "viewer";
      username: string;
      fullName: string;
    };
    return NextResponse.json({ authenticated: true, ...parsed });
  } catch {
    return NextResponse.json({ authenticated: false });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      username?: string;
      password?: string;
    };
    const username = (body.username ?? "").trim().toLowerCase();
    const password = body.password ?? "";

    let session: {
      role: "admin" | "viewer";
      username: string;
      fullName: string;
    } | null = null;

    // 1. Check master Admin password (works with blank username or "admin")
    if (
      (!username || username === "admin") &&
      password === EXPECTED_PASSWORD
    ) {
      session = {
        role: "admin",
        username: "admin",
        fullName: "Administrator",
      };
    } else if (username && password) {
      // 2. Check dashboard_users table for sub-users (admin or viewer)
      const supabase = getSupabase();
      const { data } = await supabase
        .from("dashboard_users")
        .select("username, password, full_name, role, is_active")
        .eq("username", username)
        .eq("is_active", true)
        .maybeSingle();

      if (data && data.password === password) {
        session = {
          role: data.role as "admin" | "viewer",
          username: data.username,
          fullName: data.full_name,
        };
      }
    }

    if (!session) {
      return NextResponse.json(
        { authenticated: false, error: "Incorrect username or password." },
        { status: 401 }
      );
    }

    const res = NextResponse.json({ authenticated: true, ...session });
    res.cookies.set(COOKIE_NAME, encodeURIComponent(JSON.stringify(session)), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch {
    return NextResponse.json(
      { authenticated: false, error: "Invalid request." },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(COOKIE_NAME);
  return res;
}
