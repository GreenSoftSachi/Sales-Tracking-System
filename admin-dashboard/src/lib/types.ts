export interface Rep {
  id: string;
  auth_user_id: string | null;
  employee_code: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  pin?: string | null;
  pin_reset_requested?: boolean;
  pin_reset_requested_at?: string | null;
  avatar_url?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface DashboardUser {
  id: string;
  username: string;
  password: string;
  full_name: string;
  role: "admin" | "viewer";
  is_active: boolean;
  created_at: string;
}

export interface AttendanceRecord {
  id: string;
  rep_id: string;
  action: "start_day" | "end_day";
  recorded_at: string;
  latitude: number | null;
  longitude: number | null;
  notes: string | null;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code">;
}

export interface Dealer {
  id: string;
  dealer_code: string;
  shop_name: string;
  owner_name: string | null;
  phone: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  geofence_radius_m: number;
  qr_token: string;
  is_active: boolean;
  created_at: string;
}

export interface ScanRecord {
  id: string;
  rep_id: string;
  dealer_id: string;
  check_type: "check_in" | "check_out";
  scanned_at: string;
  offline_recorded_at: string | null;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  distance_m: number | null;
  is_within_geofence: boolean;
  is_mock_location: boolean;
  device_info: string | null;
  notes: string | null;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code" | "phone">;
  dealers?: Pick<Dealer, "id" | "dealer_code" | "shop_name" | "owner_name" | "address">;
}

export interface RepLocation {
  rep_id: string;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  is_mock_location: boolean;
  updated_at: string;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code" | "phone">;
}
