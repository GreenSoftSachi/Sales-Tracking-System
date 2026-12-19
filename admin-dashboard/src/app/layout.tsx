import type { Metadata } from "next";
import { AdminGuard } from "@/components/AdminGuard";
import { Sidebar } from "@/components/Sidebar";
import "./globals.css";

export const metadata: Metadata = {
  title: "RouteForce — Techsas International (Pvt) Ltd",
  description: "Real-time sales representative QR check-in, beat & GPS tracking dashboard",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col md:flex-row bg-slate-50">
        <AdminGuard>
          <Sidebar />
          <main className="flex-1 min-w-0 p-4 md:p-6 overflow-y-auto">
            {children}
          </main>
        </AdminGuard>
      </body>
    </html>
  );
}
