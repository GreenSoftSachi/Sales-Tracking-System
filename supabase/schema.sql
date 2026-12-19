-- ============================================================================
-- Sales Rep Live QR Tracking System - Supabase PostgreSQL Schema
-- Run this entire script in your Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- Enable UUID extension
create extension if not exists "pgcrypto";

-- 1. SALES REPS TABLE
create table if not exists public.reps (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  employee_code text unique not null, -- ETF Number (e.g. 4521 or REP-001)
  full_name text not null,
  phone text,
  email text,
  pin text,
  pin_reset_requested boolean not null default false,
  pin_reset_requested_at timestamptz,
  avatar_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. DEALERS / SHOPS TABLE
create table if not exists public.dealers (
  id uuid primary key default gen_random_uuid(),
  dealer_code text unique not null,
  shop_name text not null,
  owner_name text,
  phone text,
  address text,
  latitude double precision,
  longitude double precision,
  geofence_radius_m integer not null default 25,
  qr_token text unique not null default encode(gen_random_bytes(12), 'hex'),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. QR SCANS / SHOP VISITS TABLE
create table if not exists public.scans (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.reps(id) on delete cascade,
  dealer_id uuid not null references public.dealers(id) on delete cascade,
  check_type text not null default 'check_in' check (check_type in ('check_in', 'check_out')),
  scanned_at timestamptz not null default now(), -- Always server time!
  offline_recorded_at timestamptz,              -- Filled if scanned offline & synced later
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  distance_m double precision,
  is_within_geofence boolean not null default true,
  is_mock_location boolean not null default false,
  device_info text,
  notes text
);

create index if not exists idx_scans_scanned_at on public.scans (scanned_at desc);
create index if not exists idx_scans_rep_id on public.scans (rep_id);
create index if not exists idx_scans_dealer_id on public.scans (dealer_id);

-- 4. LIVE REP LOCATIONS (Latest position for Live Map)
create table if not exists public.rep_locations (
  rep_id uuid primary key references public.reps(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  is_mock_location boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- HELPER FUNCTION: Haversine distance in meters between two GPS coordinates
-- ============================================================================
create or replace function public.haversine_distance_m(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
returns double precision
language plpgsql
immutable
as $$
declare
  r constant double precision := 6371000; -- Earth radius in meters
  dlat double precision;
  dlon double precision;
  a double precision;
  c double precision;
begin
  if lat1 is null or lon1 is null or lat2 is null or lon2 is null then
    return null;
  end if;

  dlat := radians(lat2 - lat1);
  dlon := radians(lon2 - lon1);
  a := sin(dlat / 2)^2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2)^2;
  c := 2 * atan2(sqrt(a), sqrt(1 - a));
  return round((r * c)::numeric, 2)::double precision;
end;
$$;

-- ============================================================================
-- RPC FUNCTION: record_qr_scan
-- Called by the Flutter mobile app when a rep scans a shop QR code.
-- Validates QR token, calculates distance, records server timestamp, and
-- updates the rep's live location.
-- ============================================================================
create or replace function public.record_qr_scan(
  p_qr_token text,
  p_rep_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision default null,
  p_is_mock_location boolean default false,
  p_check_type text default 'check_in',
  p_device_info text default null,
  p_notes text default null,
  p_offline_recorded_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_dealer public.dealers%rowtype;
  v_rep public.reps%rowtype;
  v_distance_m double precision;
  v_within_geofence boolean := true;
  v_scan_id uuid;
  v_scanned_at timestamptz;
begin
  -- Verify rep exists and is active
  select * into v_rep from public.reps where id = p_rep_id and is_active = true;
  if not found then
    raise exception 'Sales Rep not found or inactive';
  end if;

  -- Verify dealer QR token exists and is active
  select * into v_dealer from public.dealers where qr_token = trim(p_qr_token) and is_active = true;
  if not found then
    raise exception 'Invalid or inactive Shop QR Code';
  end if;

  -- Calculate distance if dealer has registered GPS coordinates.
  -- If dealer has NO GPS coordinates yet, auto-capture them from this first scan!
  if v_dealer.latitude is null or v_dealer.longitude is null then
    update public.dealers
    set latitude = p_latitude,
        longitude = p_longitude
    where id = v_dealer.id;

    v_dealer.latitude := p_latitude;
    v_dealer.longitude := p_longitude;
    v_distance_m := 0;
    v_within_geofence := true;
  else
    v_distance_m := public.haversine_distance_m(
      p_latitude, p_longitude,
      v_dealer.latitude, v_dealer.longitude
    );
    v_within_geofence := (v_distance_m <= v_dealer.geofence_radius_m);
  end if;

  -- If rep is checking into a new shop while still checked into a previous shop,
  -- automatically check out of the previous shop first!
  if coalesce(p_check_type, 'check_in') = 'check_in' then
    declare
      v_last_scan public.scans%rowtype;
    begin
      select * into v_last_scan
      from public.scans
      where rep_id = v_rep.id
      order by scanned_at desc
      limit 1;

      if found and v_last_scan.check_type = 'check_in' and v_last_scan.dealer_id <> v_dealer.id then
        insert into public.scans (
          rep_id,
          dealer_id,
          check_type,
          offline_recorded_at,
          latitude,
          longitude,
          accuracy_m,
          distance_m,
          is_within_geofence,
          is_mock_location,
          device_info,
          notes
        )
        values (
          v_rep.id,
          v_last_scan.dealer_id,
          'check_out',
          p_offline_recorded_at,
          p_latitude,
          p_longitude,
          p_accuracy_m,
          null,
          true,
          coalesce(p_is_mock_location, false),
          p_device_info,
          'Auto check-out: switched to ' || v_dealer.shop_name
        );
      end if;
    end;
  end if;

  -- Insert scan using server timestamp
  insert into public.scans (
    rep_id,
    dealer_id,
    check_type,
    offline_recorded_at,
    latitude,
    longitude,
    accuracy_m,
    distance_m,
    is_within_geofence,
    is_mock_location,
    device_info,
    notes
  )
  values (
    v_rep.id,
    v_dealer.id,
    coalesce(p_check_type, 'check_in'),
    p_offline_recorded_at,
    p_latitude,
    p_longitude,
    p_accuracy_m,
    v_distance_m,
    v_within_geofence,
    coalesce(p_is_mock_location, false),
    p_device_info,
    p_notes
  )
  returning id, scanned_at into v_scan_id, v_scanned_at;

  -- Update live rep location
  insert into public.rep_locations (rep_id, latitude, longitude, accuracy_m, is_mock_location, updated_at)
  values (v_rep.id, p_latitude, p_longitude, p_accuracy_m, coalesce(p_is_mock_location, false), now())
  on conflict (rep_id) do update set
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy_m = excluded.accuracy_m,
    is_mock_location = excluded.is_mock_location,
    updated_at = excluded.updated_at;

  return jsonb_build_object(
    'scan_id', v_scan_id,
    'scanned_at', v_scanned_at,
    'rep_name', v_rep.full_name,
    'dealer_id', v_dealer.id,
    'dealer_code', v_dealer.dealer_code,
    'shop_name', v_dealer.shop_name,
    'owner_name', v_dealer.owner_name,
    'qr_token', v_dealer.qr_token,
    'shop_latitude', v_dealer.latitude,
    'shop_longitude', v_dealer.longitude,
    'geofence_radius_m', v_dealer.geofence_radius_m,
    'distance_m', v_distance_m,
    'is_within_geofence', v_within_geofence,
    'is_mock_location', coalesce(p_is_mock_location, false)
  );
end;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- Note: For quick setup & testing, authenticated users can read/write.
-- Tighten these policies for production if needed.
-- ============================================================================
alter table public.reps enable row level security;
alter table public.dealers enable row level security;
alter table public.scans enable row level security;
alter table public.rep_locations enable row level security;

-- Allow authenticated & anon (for initial demo/dashboard) - tighten in production!
create policy "Allow all access to reps" on public.reps for all using (true) with check (true);
create policy "Allow all access to dealers" on public.dealers for all using (true) with check (true);
create policy "Allow all access to scans" on public.scans for all using (true) with check (true);
create policy "Allow all access to rep_locations" on public.rep_locations for all using (true) with check (true);

-- ============================================================================
-- ENABLE REALTIME FOR LIVE DASHBOARD
-- ============================================================================
alter publication supabase_realtime add table public.scans;
alter publication supabase_realtime add table public.rep_locations;

-- Ensure pin & reset columns exist if upgrading an existing database
alter table public.reps add column if not exists pin text;
alter table public.reps add column if not exists pin_reset_requested boolean not null default false;
alter table public.reps add column if not exists pin_reset_requested_at timestamptz;
alter table public.reps add column if not exists avatar_url text;

-- 5. DASHBOARD USERS TABLE (Admin & Sub-Users / Supervisors)
create table if not exists public.dashboard_users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password text not null,
  full_name text not null,
  role text not null default 'viewer' check (role in ('admin', 'viewer')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.dashboard_users enable row level security;
drop policy if exists "Allow all access to dashboard_users" on public.dashboard_users;
create policy "Allow all access to dashboard_users" on public.dashboard_users for all to anon, authenticated using (true) with check (true);
grant all on table public.dashboard_users to anon, authenticated;

-- 6. DAILY ATTENDANCE TABLE (Start Day / End Day)
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.reps(id) on delete cascade,
  action text not null check (action in ('start_day', 'end_day')),
  recorded_at timestamptz not null default now(),
  latitude double precision,
  longitude double precision,
  notes text
);

create index if not exists idx_attendance_recorded_at on public.attendance (recorded_at desc);
alter table public.attendance enable row level security;
drop policy if exists "Allow all access to attendance" on public.attendance;
create policy "Allow all access to attendance" on public.attendance for all to anon, authenticated using (true) with check (true);
grant all on table public.attendance to anon, authenticated;

-- ============================================================================
-- SAMPLE SEED DATA (Optional - helps you test immediately)
-- ============================================================================
insert into public.reps (employee_code, full_name, phone, email)
values
  ('REP-001', 'Kasun Perera', '0771234567', 'kasun@company.lk'),
  ('REP-002', 'Nimal Silva', '0777654321', 'nimal@company.lk')
on conflict (employee_code) do nothing;

insert into public.dealers (dealer_code, shop_name, owner_name, phone, address, latitude, longitude, geofence_radius_m, qr_token)
values
  ('DLR-001', 'Saman Super Stores', 'Saman Kumara', '0112345678', 'No 45, Galle Road, Colombo 03', 6.9061, 79.8520, 150, 'QR-DLR-001-SAMAN'),
  ('DLR-002', 'Lanka Traders', 'Ruwan Jayawardena', '0112987654', 'No 12, Kandy Road, Kadawatha', 7.0019, 79.9513, 150, 'QR-DLR-002-LANKA')
on conflict (dealer_code) do nothing;
