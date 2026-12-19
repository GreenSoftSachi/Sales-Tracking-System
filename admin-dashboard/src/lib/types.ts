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
  monthly_sales_target?: number;
  is_active: boolean;
  created_at: string;
}

export interface DashboardUser {
  id: string;
  username: string;
  password: string;
  full_name: string;
  role: "admin" | "manager" | "viewer";
  permissions?: string[];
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
  selfie_url?: string | null;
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
  credit_limit?: number;
  outstanding_balance?: number;
  photo_url?: string | null;
  created_by_rep_id?: string | null;
  approval_status?: "pending" | "approved" | "rejected";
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
  photo_url?: string | null;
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
  battery_pct?: number | null;
  is_on_duty?: boolean;
  gps_enabled?: boolean;
  is_mock_location: boolean;
  updated_at: string;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code" | "phone">;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  unit_price: number;
  stock_qty: number;
  is_active: boolean;
  created_at: string;
}

export interface Order {
  id: string;
  order_no: string;
  rep_id: string;
  dealer_id: string;
  status: "pending" | "approved" | "rejected";
  total_amount: number;
  notes: string | null;
  created_at: string;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code">;
  dealers?: Pick<Dealer, "id" | "dealer_code" | "shop_name">;
}

export interface Collection {
  id: string;
  rep_id: string;
  dealer_id: string;
  amount: number;
  method: "cash" | "cheque" | "credit" | "bank_transfer" | "pending";
  reference_no: string | null;
  notes: string | null;
  collected_at: string;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code">;
  dealers?: Pick<Dealer, "id" | "dealer_code" | "shop_name">;
}

export interface Expense {
  id: string;
  rep_id: string;
  category: string;
  amount: number;
  description: string | null;
  receipt_photo_url: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code">;
}

export interface BeatPlan {
  id: string;
  rep_id: string;
  dealer_id: string;
  plan_date: string;
  stop_order: number;
  notes: string | null;
  created_at: string;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code">;
  dealers?: Pick<Dealer, "id" | "dealer_code" | "shop_name" | "address" | "latitude" | "longitude">;
}

export interface LeaveRequest {
  id: string;
  rep_id: string;
  leave_date: string;
  reason: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reps?: Pick<Rep, "id" | "full_name" | "employee_code">;
}
