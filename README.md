# FieldTrack Pro — Live Sales Rep QR & GPS Tracking System

A complete, real-time sales representative tracking system with:
- **Supabase Backend (`supabase/schema.sql`)**: PostgreSQL schema, server-side timestamps, Haversine geofence distance calculation, Mock GPS flagging, and Realtime live sync.
- **Admin Live Dashboard (`admin-dashboard/`)**: Next.js + Tailwind CSS + Leaflet Live Map + Real-time QR Scan Feed + Printable Dealer QR Code Generator + CSV Reports.
- **Mobile App (`mobile-app/`)**: Flutter (Android & iOS) app with QR Scanner, Auto-GPS prompt, Fake GPS detection, and Offline Scan Queue.

---

## 1. Supabase Setup (Free Cloud Backend)

1. Go to [https://supabase.com](https://supabase.com) and create a free project.
2. Open **SQL Editor → New Query**, paste the entire contents of `supabase/schema.sql`, and click **Run**.
3. Go to **Project Settings → API** and copy:
   - **Project URL**
   - **anon public key**

---

## 2. Admin Live Dashboard Setup (`admin-dashboard/`)

> Requires **Node.js 18+** installed on your computer (or deploy directly to **Vercel** for free).

```bash
cd admin-dashboard
cp .env.local.example .env.local
# Edit .env.local and paste your Supabase URL and Anon Key

npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser:
- **Live Monitor (`/`)**: Real-time map, live QR scan feed, KPI cards, CSV export.
- **Dealers & QR (`/dealers`)**: Add shops, set GPS geofence radius, and download/print unique QR code cards.
- **Sales Reps (`/reps`)**: Add/manage sales reps (`REP-001`, `REP-002`, etc.).
- **Scan Reports (`/reports`)**: Filter scan history by date, rep, dealer, or GPS alerts.

---

## 3. Flutter Mobile App Setup (`mobile-app/`)

> Requires **Flutter SDK** installed (or use GitHub Actions / Codemagic to build Android APK & iOS IPA).

1. Open `mobile-app/lib/config.dart` and replace `YOUR_PROJECT_ID` and `YOUR_SUPABASE_ANON_KEY` with your Supabase credentials.
2. Run:
   ```bash
   cd mobile-app
   flutter create . --platforms=android,ios
   flutter pub get
   flutter run
   ```
3. To build a release Android APK:
   ```bash
   flutter build apk --release
   ```
4. Sign in on the app using any sample Employee Code from `schema.sql` (e.g., `REP-001` or `REP-002`).
