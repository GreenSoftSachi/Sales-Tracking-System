-- ============================================================================
-- FieldTrack Pro - Complete Supabase PostgreSQL Schema
-- Safe to run on both a brand-new database AND an existing database!
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. SALES REPS TABLE
create table if not exists public.reps (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  employee_code text unique not null, -- ETF Number
  full_name text not null,
  phone text,
  email text,
  pin text,
  pin_reset_requested boolean not null default false,
  pin_reset_requested_at timestamptz,
  avatar_url text,
  monthly_sales_target numeric not null default 0,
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
  geofence_radius_m integer not null default 20,
  credit_limit numeric not null default 0,
  outstanding_balance numeric not null default 0,
  photo_url text,
  created_by_rep_id uuid references public.reps(id) on delete set null,
  approval_status text not null default 'approved' check (approval_status in ('pending', 'approved', 'rejected')),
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
  scanned_at timestamptz not null default now(),
  offline_recorded_at timestamptz,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  distance_m double precision,
  is_within_geofence boolean not null default true,
  is_mock_location boolean not null default false,
  photo_url text,
  device_info text,
  notes text
);

create index if not exists idx_scans_scanned_at on public.scans (scanned_at desc);
create index if not exists idx_scans_rep_id on public.scans (rep_id);
create index if not exists idx_scans_dealer_id on public.scans (dealer_id);

-- 4. LIVE REP LOCATIONS
create table if not exists public.rep_locations (
  rep_id uuid primary key references public.reps(id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  battery_pct integer,
  is_on_duty boolean not null default false,
  gps_enabled boolean not null default true,
  is_mock_location boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 5. DASHBOARD USERS (Admin / Area Manager / Supervisor)
create table if not exists public.dashboard_users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password text not null,
  full_name text not null,
  role text not null default 'viewer' check (role in ('admin', 'manager', 'viewer')),
  permissions jsonb not null default '["live_map","dealers","beats","orders","expenses","reps","reports"]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 6. DAILY ATTENDANCE (Start Day / End Day + Selfie + GPS)
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.reps(id) on delete cascade,
  action text not null check (action in ('start_day', 'end_day')),
  recorded_at timestamptz not null default now(),
  latitude double precision,
  longitude double precision,
  selfie_url text,
  notes text
);

create index if not exists idx_attendance_recorded_at on public.attendance (recorded_at desc);

-- 7. PRODUCT CATALOG
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text unique not null,
  name text not null,
  unit_price numeric not null default 0,
  stock_qty integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 8. ORDERS & ORDER ITEMS
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,
  rep_id uuid not null references public.reps(id) on delete cascade,
  dealer_id uuid not null references public.dealers(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  total_amount numeric not null default 0,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  qty integer not null default 1,
  unit_price numeric not null default 0,
  line_total numeric not null default 0
);

-- 9. PAYMENTS & COLLECTIONS
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.reps(id) on delete cascade,
  dealer_id uuid not null references public.dealers(id) on delete cascade,
  amount numeric not null default 0,
  method text not null default 'cash' check (method in ('cash', 'cheque', 'credit', 'bank_transfer', 'pending')),
  reference_no text,
  notes text,
  collected_at timestamptz not null default now()
);

-- 10. EXPENSE CLAIMS
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.reps(id) on delete cascade,
  category text not null default 'petrol',
  amount numeric not null default 0,
  description text,
  receipt_photo_url text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

-- 11. DAILY BEAT / ROUTE PLANS
create table if not exists public.beat_plans (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.reps(id) on delete cascade,
  dealer_id uuid not null references public.dealers(id) on delete cascade,
  plan_date date not null default current_date,
  stop_order integer not null default 1,
  notes text,
  created_at timestamptz not null default now()
);

-- 12. LEAVE REQUESTS
create table if not exists public.leaves (
  id uuid primary key default gen_random_uuid(),
  rep_id uuid not null references public.reps(id) on delete cascade,
  leave_date date not null,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

-- ============================================================================
-- SAFE COLUMN UPGRADES FOR EXISTING DATABASES
-- ============================================================================
alter table public.reps add column if not exists pin text;
alter table public.reps add column if not exists pin_reset_requested boolean not null default false;
alter table public.reps add column if not exists pin_reset_requested_at timestamptz;
alter table public.reps add column if not exists avatar_url text;
alter table public.reps add column if not exists monthly_sales_target numeric not null default 0;

alter table public.dealers add column if not exists credit_limit numeric not null default 0;
alter table public.dealers add column if not exists outstanding_balance numeric not null default 0;
alter table public.dealers add column if not exists photo_url text;
alter table public.dealers add column if not exists created_by_rep_id uuid references public.reps(id) on delete set null;
alter table public.dealers add column if not exists approval_status text not null default 'approved';

alter table public.dashboard_users add column if not exists permissions jsonb not null default '["live_map","dealers","beats","orders","expenses","reps","reports"]'::jsonb;

-- Sequential DLR-0001, DLR-0002... generator
create or replace function public.next_dealer_code()
returns text
language plpgsql
security definer
as $$
declare
  v_max integer := 0;
begin
  select coalesce(max(
    case
      when dealer_code ~ '^DLR-[0-9]+$' then substring(dealer_code from 5)::integer
      else 0
    end
  ), 0) into v_max
  from public.dealers;

  return 'DLR-' || lpad((v_max + 1)::text, 4, '0');
end;
$$;

alter table public.scans add column if not exists photo_url text;
alter table public.rep_locations add column if not exists battery_pct integer;
alter table public.rep_locations add column if not exists is_on_duty boolean not null default false;
alter table public.rep_locations add column if not exists gps_enabled boolean not null default true;
alter table public.attendance add column if not exists selfie_url text;

-- Allow bank_transfer & pending in collections.method
alter table public.collections drop constraint if exists collections_method_check;
alter table public.collections add constraint collections_method_check check (method in ('cash', 'cheque', 'credit', 'bank_transfer', 'pending'));

-- ============================================================================
-- HELPER FUNCTION: Haversine distance in meters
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
  r constant double precision := 6371000;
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
-- ============================================================================
drop function if exists public.record_qr_scan(
  text, uuid, double precision, double precision, double precision,
  boolean, text, text, text, timestamptz
);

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
  p_offline_recorded_at timestamptz default null,
  p_photo_url text default null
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
  v_last_scan public.scans%rowtype;
begin
  select * into v_rep from public.reps where id = p_rep_id and is_active = true;
  if not found then
    raise exception 'Sales Rep not found or inactive';
  end if;

  select * into v_dealer from public.dealers where qr_token = trim(p_qr_token) and is_active = true;
  if not found then
    raise exception 'Invalid or inactive Shop QR Code';
  end if;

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

  -- Auto check-out previous shop if switching within 25m
  if coalesce(p_check_type, 'check_in') = 'check_in' then
    select * into v_last_scan
    from public.scans
    where rep_id = v_rep.id
    order by scanned_at desc
    limit 1;

    if found and v_last_scan.check_type = 'check_in' and v_last_scan.dealer_id <> v_dealer.id then
      insert into public.scans (
        rep_id, dealer_id, check_type, offline_recorded_at,
        latitude, longitude, accuracy_m, distance_m,
        is_within_geofence, is_mock_location, device_info, notes
      ) values (
        v_rep.id, v_last_scan.dealer_id, 'check_out', p_offline_recorded_at,
        p_latitude, p_longitude, p_accuracy_m, null,
        true, coalesce(p_is_mock_location, false), p_device_info,
        'Auto check-out: switched to ' || v_dealer.shop_name
      );
    end if;
  end if;

  insert into public.scans (
    rep_id, dealer_id, check_type, offline_recorded_at,
    latitude, longitude, accuracy_m, distance_m,
    is_within_geofence, is_mock_location, photo_url, device_info, notes
  ) values (
    v_rep.id, v_dealer.id, coalesce(p_check_type, 'check_in'), p_offline_recorded_at,
    p_latitude, p_longitude, p_accuracy_m, v_distance_m,
    v_within_geofence, coalesce(p_is_mock_location, false), p_photo_url, p_device_info, p_notes
  )
  returning id, scanned_at into v_scan_id, v_scanned_at;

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
-- RLS POLICIES & API GRANTS
-- ============================================================================
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
grant all on all routines in schema public to anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'reps', 'dealers', 'scans', 'rep_locations', 'dashboard_users',
    'attendance', 'products', 'orders', 'order_items', 'collections',
    'expenses', 'beat_plans', 'leaves'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Allow all access to %s" on public.%I', t, t);
    execute format('create policy "Allow all access to %s" on public.%I for all to anon, authenticated using (true) with check (true)', t, t);
  end loop;
end $$;

-- ============================================================================
-- SAMPLE SEED DATA (Safe idempotent)
-- ============================================================================
insert into public.products (sku, name, unit_price, stock_qty)
values
  ('PRD-001', 'Sample Biscuit Pack 200g', 250, 500),
  ('PRD-002', 'Sample Milk Powder 400g', 1150, 300),
  ('PRD-003', 'Sample Tea Packet 100g', 480, 400)
on conflict (sku) do nothing;

notify pgrst, 'reload schema';
