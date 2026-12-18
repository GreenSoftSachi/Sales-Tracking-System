import { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "fieldtrack_admin_session";
const EXPECTED_PASSWORD = process.env.ADMIN_PASSWORD ?? "Techsas@..2026#";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(COOKIE_NAME)?.value;
  return NextResponse.json({ authenticated: token === "valid" });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { password?: string };
    if (body.password !== EXPECTED_PASSWORD) {
      return NextResponse.json(
        { authenticated: false, error: "Incorrect admin password." },
        { status: 401 }
      );
    }

    const res = NextResponse.json({ authenticated: true });
    res.cookies.set(COOKIE_NAME, "valid", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7 days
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
