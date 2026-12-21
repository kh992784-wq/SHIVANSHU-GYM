export type UserRole = 'admin' | 'staff';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
}

export interface SessionMeta {
  todayIST: string;
  renewalWindowDays: number;
  gymName: string;
  branchName: string;
}

export type NavSection =
  | 'overview'
  | 'members'
  | 'plans'
  | 'attendance'
  | 'payments'
  | 'reports'
  | 'settings';

export interface DashboardData {
  todayIST: string;
  kpis: {
    totalMembers: number;
    activeMembers: number;
    newMembersThisMonth: number;
    activeMemberships: number;
    activePlansCount: number;
    dueForRenewalCount: number;
    expiredMembershipsCount: number;
    todayCheckins: number;
    monthlyRevenue: number;
    totalPendingDues: number;
  };
  growthSeries: Array<{
    month: string;
    monthKey: string;
    totalMembers: number;
    newMembers: number;
    revenue: number;
  }>;
  recentActivity: Array<{
    type: 'checkin' | 'payment' | 'membership';
    member_id: number;
    title: string;
    subtitle: string;
    timestamp: string;
  }>;
  upcomingRenewals: Array<{
    membership_id: number;
    member_id: number;
    member_name: string;
    member_phone: string;
    plan_name: string;
    end_date: string;
    days_remaining: number;
    status: string;
  }>;
}

export interface MemberListItem {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  address: string | null;
  emergency_contact: string | null;
  join_date: string;
  status: 'active' | 'inactive';
  plan_name: string | null;
  plan_duration_days: number | null;
  membership_id: number | null;
  membership_start: string | null;
  membership_end: string | null;
  membership_status: 'active' | 'due_for_renewal' | 'expired' | null;
  days_remaining: number | null;
  total_due: number;
  checked_in_today: boolean;
}

export interface MembershipRecord {
  id: number;
  member_id: number;
  plan_id: number;
  start_date: string;
  end_date: string;
  fee_amount: number;
  created_at: string;
  plan_name: string;
  duration_days: number;
  plan_status: string;
  paid_amount: number;
  due_amount: number;
  computed_status: 'active' | 'due_for_renewal' | 'expired';
  days_remaining: number;
}

export interface MemberProfile {
  member: {
    id: number;
    name: string;
    phone: string;
    email: string | null;
    address: string | null;
    emergency_contact: string | null;
    join_date: string;
    status: 'active' | 'inactive';
    created_at: string;
  };
  memberships: MembershipRecord[];
  attendance: Array<{
    id: number;
    checkin_at: string;
    checkin_date: string;
    recorded_by_name: string;
    recorded_by_username: string;
  }>;
  payments: Array<{
    id: number;
    membership_id: number | null;
    amount: number;
    method: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer';
    reference_number: string | null;
    notes: string | null;
    paid_at: string;
    paid_date: string;
    status: 'paid' | 'partial' | 'pending' | 'refunded';
    plan_name: string | null;
    recorded_by_name: string;
  }>;
  totalDue: number;
  checkedInToday: boolean;
  totalCheckins: number;
}

export interface PlanItem {
  id: number;
  name: string;
  duration_days: number;
  fee: number;
  description: string | null;
  status: 'active' | 'inactive';
  created_at: string;
  active_memberships: number;
  total_assignments: number;
}

export interface AttendanceRecord {
  id: number;
  member_id: number;
  checkin_at: string;
  checkin_date: string;
  member_name: string;
  member_phone: string;
  member_status: 'active' | 'inactive';
  recorded_by_name: string;
  recorded_by_username: string;
}

export interface PaymentRecord {
  id: number;
  member_id: number;
  membership_id: number | null;
  amount: number;
  method: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer';
  reference_number: string | null;
  notes: string | null;
  paid_at: string;
  paid_date: string;
  status: 'paid' | 'partial' | 'pending' | 'refunded';
  member_name: string;
  member_phone: string;
  plan_name: string | null;
  recorded_by_name: string;
}

export interface DueItem {
  membership_id: number;
  member_id: number;
  member_name: string;
  member_phone: string;
  member_status: string;
  plan_name: string;
  start_date: string;
  end_date: string;
  fee_amount: number;
  paid_amount: number;
  due_amount: number;
}

export interface ReportData {
  type: string;
  title: string;
  generatedAtIST: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summary: Record<string, number>;
}

export interface StaffUser {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  is_active: number;
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: string;
  created_at: string;
  username: string;
  full_name: string;
}

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}
