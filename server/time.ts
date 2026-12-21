/**
 * Asia/Kolkata (IST) date and time utilities.
 * Uses explicit UTC+05:30 offset calculations so results are deterministic
 * regardless of the host server timezone.
 */

export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const RENEWAL_WINDOW_DAYS = 7;

export function getISTDate(date: Date = new Date()): Date {
  return new Date(date.getTime() + IST_OFFSET_MS);
}

/** Returns YYYY-MM-DD in Asia/Kolkata */
export function getISTDateStr(date: Date = new Date()): string {
  const ist = getISTDate(date);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns ISO-like timestamp with explicit +05:30 offset: YYYY-MM-DDTHH:mm:ss+05:30 */
export function getISTTimestamp(date: Date = new Date()): string {
  const ist = getISTDate(date);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  const ss = String(ist.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}+05:30`;
}

export function isValidDateStr(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

/** Signed day difference (toDate - fromDate) */
export function diffDays(fromDateStr: string, toDateStr: string): number {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
}

export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getLastNMonthsIST(count: number): Array<{ key: string; label: string; endDate: string }> {
  const today = getISTDateStr();
  const [cy, cm] = today.split('-').map(Number);
  const result: Array<{ key: string; label: string; endDate: string }> = [];

  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(cy, cm - 1 - i, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const endDate = `${key}-${String(lastDay).padStart(2, '0')}`;
    result.push({
      key,
      label: `${MONTH_NAMES[m]} ${String(y).slice(-2)}`,
      endDate,
    });
  }
  return result;
}

export type ComputedMembershipStatus = 'active' | 'due_for_renewal' | 'expired';

/**
 * Dynamic membership status based on IST today and 7-day renewal window.
 */
export function computeMembershipStatus(
  endDateStr: string,
  todayIST: string = getISTDateStr()
): ComputedMembershipStatus {
  const daysRemaining = diffDays(todayIST, endDateStr);
  if (daysRemaining < 0) return 'expired';
  if (daysRemaining <= RENEWAL_WINDOW_DAYS) return 'due_for_renewal';
  return 'active';
}
