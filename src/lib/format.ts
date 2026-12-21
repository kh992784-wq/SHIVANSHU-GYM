/**
 * INR, phone, and IST display formatting helpers for Shivanshu Fitness.
 */

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function formatINR(amount: number | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return inrFormatter.format(Math.round(num));
}

export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return phone;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Formats "YYYY-MM-DD" to "12 Dec 2026" */
export function formatDateShort(dateStr: string | null | undefined): string {
  if (!dateStr || dateStr.length < 10) return '—';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return `${String(d).padStart(2, '0')} ${SHORT_MONTHS[m - 1] ?? ''} ${y}`;
}

/** Formats "YYYY-MM-DD" to "Monday, 21 December 2026" */
export function formatDateLong(dateStr: string | null | undefined): string {
  if (!dateStr || dateStr.length < 10) return '—';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${FULL_WEEKDAYS[dt.getUTCDay()]}, ${d} ${FULL_MONTHS[m - 1]} ${y}`;
}

/** Formats IST timestamp "YYYY-MM-DDTHH:mm:ss+05:30" to "10:42 AM" */
export function formatTimeIST(ts: string | null | undefined): string {
  if (!ts || ts.length < 16) return '—';
  const timePart = ts.slice(11, 16);
  const [hhRaw, mm] = timePart.split(':').map(Number);
  if (Number.isNaN(hhRaw) || Number.isNaN(mm)) return timePart;
  const suffix = hhRaw >= 12 ? 'PM' : 'AM';
  const hh = hhRaw % 12 || 12;
  return `${hh}:${String(mm).padStart(2, '0')} ${suffix}`;
}

/** Formats IST timestamp to "12 Dec 2026 · 10:42 AM" */
export function formatDateTimeIST(ts: string | null | undefined): string {
  if (!ts) return '—';
  return `${formatDateShort(ts.slice(0, 10))} · ${formatTimeIST(ts)}`;
}

/** Current IST date string YYYY-MM-DD from browser */
export function getBrowserISTDateStr(): string {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysClient(dateStr: string, days: number): string {
  if (!dateStr || dateStr.length < 10) return '';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function statusLabel(status: string | null | undefined): string {
  if (!status) return 'No Plan';
  switch (status) {
    case 'active':
      return 'Active';
    case 'inactive':
      return 'Inactive';
    case 'due_for_renewal':
      return 'Due for Renewal';
    case 'expired':
      return 'Expired';
    case 'paid':
      return 'Paid';
    case 'partial':
      return 'Partial';
    case 'pending':
      return 'Pending';
    case 'refunded':
      return 'Refunded';
    default:
      return status.charAt(0).toUpperCase() + status.slice(1);
  }
}

export function statusTextClass(status: string | null | undefined): string {
  switch (status) {
    case 'active':
    case 'paid':
      return 'text-emerald-700 font-semibold';
    case 'due_for_renewal':
    case 'partial':
      return 'text-amber-700 font-semibold';
    case 'expired':
    case 'refunded':
    case 'pending':
      return 'text-red-600 font-semibold';
    case 'inactive':
    default:
      return 'text-slate-500 font-medium';
  }
}
