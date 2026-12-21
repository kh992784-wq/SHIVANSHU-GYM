import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { getDb } from './db';
import { requireAuth, requireRole } from './middleware';
import {
  csvCell,
  generateSessionToken,
  hashPassword,
  hashToken,
  logAudit,
  normalizeIndianPhone,
  verifyPassword,
} from './security';
import {
  addDaysToDateStr,
  computeMembershipStatus,
  diffDays,
  getISTDateStr,
  getISTTimestamp,
  getLastNMonthsIST,
  isValidDateStr,
  RENEWAL_WINDOW_DAYS,
} from './time';

export const apiRouter = Router();

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer'] as const;
const PAYMENT_STATUSES = ['paid', 'partial', 'pending', 'refunded'] as const;

// Helper to fetch gym settings as an object
function getGymSettings(): Record<string, string> {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

// Helper to calculate paid amount for a membership
function getMembershipPaidMap(): Map<number, number> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT membership_id, COALESCE(SUM(amount), 0) AS paid
       FROM payments
       WHERE membership_id IS NOT NULL AND status IN ('paid', 'partial')
       GROUP BY membership_id`
    )
    .all() as Array<{ membership_id: number; paid: number }>;
  const map = new Map<number, number>();
  for (const r of rows) {
    map.set(r.membership_id, Number(r.paid));
  }
  return map;
}

// Dummy hash for constant-time rejection when username doesn't exist
const DUMMY_HASH = hashPassword('not-a-real-password-placeholder');

function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => i.message).join(' ');
}

function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// AUTHENTICATION ROUTES
// ─────────────────────────────────────────────────────────────────────────────

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.').max(64),
  password: z.string().min(1, 'Password is required.').max(200),
});

apiRouter.post('/auth/login', (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter both username and password.' });
    return;
  }

  const { username, password } = parsed.data;
  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, username, full_name, password_hash, role, is_active
       FROM users WHERE username = ?`
    )
    .get(username) as
    | {
        id: number;
        username: string;
        full_name: string;
        password_hash: string;
        role: 'admin' | 'staff';
        is_active: number;
      }
    | undefined;

  if (!user) {
    verifyPassword(password, DUMMY_HASH);
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  const valid = verifyPassword(password, user.password_hash);
  if (!valid || user.is_active !== 1) {
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = Date.now() + SESSION_TTL_MS;

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(tokenHash, user.id, expiresAt, getISTTimestamp());

  logAudit(db, {
    userId: user.id,
    action: 'LOGIN',
    entityType: 'Auth',
    entityId: user.id,
    details: `${user.username} (${user.role}) signed in.`,
  });

  const settings = getGymSettings();
  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
    },
    meta: {
      todayIST: getISTDateStr(),
      renewalWindowDays: RENEWAL_WINDOW_DAYS,
      gymName: settings.gym_name || 'Shivanshu Fitness',
      branchName: settings.branch_name || '',
    },
  });
});

apiRouter.post('/auth/logout', requireAuth, (req: Request, res: Response) => {
  const db = getDb();
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  }
  if (req.user) {
    logAudit(db, {
      userId: req.user.id,
      action: 'LOGOUT',
      entityType: 'Auth',
      entityId: req.user.id,
      details: `${req.user.username} signed out.`,
    });
  }
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: Request, res: Response) => {
  const settings = getGymSettings();
  res.json({
    user: req.user,
    meta: {
      todayIST: getISTDateStr(),
      renewalWindowDays: RENEWAL_WINDOW_DAYS,
      gymName: settings.gym_name || 'Shivanshu Fitness',
      branchName: settings.branch_name || '',
    },
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// DASHBOARD OVERVIEW (DYNAMIC FROM DB)
// ─────────────────────────────────────────────────────────────────────────────

apiRouter.get('/dashboard', requireAuth, (req: Request, res: Response) => {
  const db = getDb();
  const today = getISTDateStr();
  const monthPrefix = `${today.slice(0, 7)}%`;

  const totalMembers = (db.prepare('SELECT COUNT(*) AS c FROM members').get() as { c: number }).c;
  const activeMembers = (
    db.prepare("SELECT COUNT(*) AS c FROM members WHERE status = 'active'").get() as { c: number }
  ).c;
  const newMembersThisMonth = (
    db.prepare('SELECT COUNT(*) AS c FROM members WHERE join_date LIKE ?').get(monthPrefix) as { c: number }
  ).c;
  const activePlansCount = (
    db.prepare("SELECT COUNT(*) AS c FROM plans WHERE status = 'active'").get() as { c: number }
  ).c;
  const todayCheckins = (
    db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE checkin_date = ?').get(today) as { c: number }
  ).c;

  const monthlyRevenue = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM payments
         WHERE status IN ('paid', 'partial') AND paid_date LIKE ?`
      )
      .get(monthPrefix) as { total: number }
  ).total;

  // Fetch latest membership per member to classify active / due_for_renewal / expired accurately
  const latestMemberships = db
    .prepare(
      `SELECT ms.id, ms.member_id, ms.plan_id, ms.start_date, ms.end_date, ms.fee_amount,
              m.name AS member_name, m.phone AS member_phone, m.status AS member_status,
              p.name AS plan_name
       FROM memberships ms
       JOIN members m ON m.id = ms.member_id
       JOIN plans p ON p.id = ms.plan_id
       WHERE ms.id IN (
         SELECT MAX(id) FROM memberships GROUP BY member_id
       )`
    )
    .all() as Array<{
    id: number;
    member_id: number;
    plan_id: number;
    start_date: string;
    end_date: string;
    fee_amount: number;
    member_name: string;
    member_phone: string;
    member_status: 'active' | 'inactive';
    plan_name: string;
  }>;

  const paidMap = getMembershipPaidMap();
  let activeMemberships = 0;
  let dueForRenewalCount = 0;
  let expiredMembershipsCount = 0;
  const upcomingRenewals: Array<{
    membership_id: number;
    member_id: number;
    member_name: string;
    member_phone: string;
    plan_name: string;
    end_date: string;
    days_remaining: number;
    status: string;
  }> = [];

  for (const ms of latestMemberships) {
    const computed = computeMembershipStatus(ms.end_date, today);
    const daysLeft = diffDays(today, ms.end_date);
    if (ms.member_status === 'active') {
      if (computed === 'active') {
        activeMemberships += 1;
      } else if (computed === 'due_for_renewal') {
        activeMemberships += 1;
        dueForRenewalCount += 1;
        upcomingRenewals.push({
          membership_id: ms.id,
          member_id: ms.member_id,
          member_name: ms.member_name,
          member_phone: ms.member_phone,
          plan_name: ms.plan_name,
          end_date: ms.end_date,
          days_remaining: daysLeft,
          status: computed,
        });
      } else {
        expiredMembershipsCount += 1;
      }
    }
  }

  upcomingRenewals.sort((a, b) => a.days_remaining - b.days_remaining);

  // Pending dues across all memberships
  const allMemberships = db
    .prepare('SELECT id, fee_amount FROM memberships')
    .all() as Array<{ id: number; fee_amount: number }>;
  let totalPendingDues = 0;
  for (const ms of allMemberships) {
    const paid = paidMap.get(ms.id) ?? 0;
    const due = Math.max(0, Number(ms.fee_amount) - paid);
    totalPendingDues += due;
  }

  // Last 6 months membership growth series (IST)
  const months = getLastNMonthsIST(6);
  const growthSeries = months.map((m) => {
    const totalByMonthEnd = (
      db.prepare('SELECT COUNT(*) AS c FROM members WHERE join_date <= ?').get(m.endDate) as { c: number }
    ).c;
    const newInMonth = (
      db.prepare('SELECT COUNT(*) AS c FROM members WHERE join_date LIKE ?').get(`${m.key}%`) as { c: number }
    ).c;
    const revenueInMonth = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS total
           FROM payments WHERE status IN ('paid', 'partial') AND paid_date LIKE ?`
        )
        .get(`${m.key}%`) as { total: number }
    ).total;
    return {
      month: m.label,
      monthKey: m.key,
      totalMembers: totalByMonthEnd,
      newMembers: newInMonth,
      revenue: Number(revenueInMonth),
    };
  });

  // Recent Activity feed (real latest events from attendance, payments, memberships)
  const recentCheckins = db
    .prepare(
      `SELECT 'checkin' AS type, m.id AS member_id, m.name AS title,
              'Checked in' AS subtitle, a.checkin_at AS timestamp
       FROM attendance a
       JOIN members m ON m.id = a.member_id
       ORDER BY a.checkin_at DESC LIMIT 5`
    )
    .all() as Array<{ type: string; member_id: number; title: string; subtitle: string; timestamp: string }>;

  const recentPayments = db
    .prepare(
      `SELECT 'payment' AS type, m.id AS member_id, m.name AS title,
              p.method || ' payment · ₹' || CAST(CAST(ROUND(p.amount) AS INTEGER) AS TEXT) || ' (' || p.status || ')' AS subtitle,
              p.paid_at AS timestamp
       FROM payments p
       JOIN members m ON m.id = p.member_id
       ORDER BY p.paid_at DESC LIMIT 5`
    )
    .all() as Array<{ type: string; member_id: number; title: string; subtitle: string; timestamp: string }>;

  const recentJoins = db
    .prepare(
      `SELECT 'membership' AS type, m.id AS member_id, m.name AS title,
              'Assigned ' || pl.name || ' plan' AS subtitle, ms.created_at AS timestamp
       FROM memberships ms
       JOIN members m ON m.id = ms.member_id
       JOIN plans pl ON pl.id = ms.plan_id
       ORDER BY ms.created_at DESC LIMIT 5`
    )
    .all() as Array<{ type: string; member_id: number; title: string; subtitle: string; timestamp: string }>;

  const recentActivity = [...recentCheckins, ...recentPayments, ...recentJoins]
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, 8);

  res.json({
    todayIST: today,
    kpis: {
      totalMembers,
      activeMembers,
      newMembersThisMonth,
      activeMemberships,
      activePlansCount,
      dueForRenewalCount,
      expiredMembershipsCount,
      todayCheckins,
      monthlyRevenue: req.user?.role === 'admin' ? Number(monthlyRevenue) : Number(monthlyRevenue),
      totalPendingDues: Number(totalPendingDues),
    },
    growthSeries,
    recentActivity,
    upcomingRenewals: upcomingRenewals.slice(0, 6),
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// MEMBERS ROUTES
// ─────────────────────────────────────────────────────────────────────────────

apiRouter.get('/members/check-phone', requireAuth, (req: Request, res: Response) => {
  const rawPhone = String(req.query.phone ?? '');
  const excludeId = req.query.excludeId ? parsePositiveIntId(String(req.query.excludeId)) : null;
  const normalized = normalizeIndianPhone(rawPhone);
  if (!normalized) {
    res.json({ valid: false, exists: false, matches: [] });
    return;
  }
  const db = getDb();
  const matches = excludeId
    ? (db
        .prepare('SELECT id, name, phone, status FROM members WHERE phone = ? AND id != ?')
        .all(normalized, excludeId) as Array<{ id: number; name: string; phone: string; status: string }>)
    : (db
        .prepare('SELECT id, name, phone, status FROM members WHERE phone = ?')
        .all(normalized) as Array<{ id: number; name: string; phone: string; status: string }>);

  res.json({ valid: true, normalized, exists: matches.length > 0, matches });
});

apiRouter.get('/members', requireAuth, (req: Request, res: Response) => {
  const db = getDb();
  const q = String(req.query.q ?? '').trim();
  const statusFilter = String(req.query.status ?? 'all').toLowerCase();
  const today = getISTDateStr();

  const clauses: string[] = [];
  const params: unknown[] = [];

  if (statusFilter === 'active' || statusFilter === 'inactive') {
    clauses.push('m.status = ?');
    params.push(statusFilter);
  }

  if (q) {
    const digitsOnly = q.replace(/\D/g, '');
    if (digitsOnly.length >= 3) {
      clauses.push('(m.name LIKE ? OR m.phone LIKE ?)');
      params.push(`%${q}%`, `%${digitsOnly}%`);
    } else {
      clauses.push('(m.name LIKE ? OR m.phone LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT m.id, m.name, m.phone, m.email, m.address, m.emergency_contact,
              m.join_date, m.status, m.created_at,
              ms.id AS membership_id, ms.start_date, ms.end_date, ms.fee_amount,
              p.name AS plan_name, p.duration_days AS plan_duration_days
       FROM members m
       LEFT JOIN memberships ms ON ms.id = (
         SELECT MAX(id) FROM memberships WHERE member_id = m.id
       )
       LEFT JOIN plans p ON p.id = ms.plan_id
       ${whereSql}
       ORDER BY m.id DESC`
    )
    .all(...params) as Array<{
    id: number;
    name: string;
    phone: string;
    email: string | null;
    address: string | null;
    emergency_contact: string | null;
    join_date: string;
    status: 'active' | 'inactive';
    created_at: string;
    membership_id: number | null;
    start_date: string | null;
    end_date: string | null;
    fee_amount: number | null;
    plan_name: string | null;
    plan_duration_days: number | null;
  }>;

  const paidMap = getMembershipPaidMap();
  const duesByMember = new Map<number, number>();
  const allMs = db
    .prepare('SELECT id, member_id, fee_amount FROM memberships')
    .all() as Array<{ id: number; member_id: number; fee_amount: number }>;
  for (const ms of allMs) {
    const due = Math.max(0, Number(ms.fee_amount) - (paidMap.get(ms.id) ?? 0));
    duesByMember.set(ms.member_id, (duesByMember.get(ms.member_id) ?? 0) + due);
  }

  const todayCheckedInRows = db
    .prepare('SELECT member_id FROM attendance WHERE checkin_date = ?')
    .all(today) as Array<{ member_id: number }>;
  const checkedInTodaySet = new Set(todayCheckedInRows.map((r) => r.member_id));

  const members = rows.map((r) => {
    const membershipStatus = r.end_date ? computeMembershipStatus(r.end_date, today) : null;
    const daysRemaining = r.end_date ? diffDays(today, r.end_date) : null;
    return {
      id: r.id,
      name: r.name,
      phone: r.phone,
      email: r.email,
      address: r.address,
      emergency_contact: r.emergency_contact,
      join_date: r.join_date,
      status: r.status,
      plan_name: r.plan_name,
      plan_duration_days: r.plan_duration_days,
      membership_id: r.membership_id,
      membership_start: r.start_date,
      membership_end: r.end_date,
      membership_status: membershipStatus,
      days_remaining: daysRemaining,
      total_due: duesByMember.get(r.id) ?? 0,
      checked_in_today: checkedInTodaySet.has(r.id),
    };
  });

  res.json({ members, total: members.length });
});

apiRouter.get('/members/:id', requireAuth, (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid member ID.' });
    return;
  }

  const db = getDb();
  const today = getISTDateStr();
  const member = db
    .prepare(
      `SELECT id, name, phone, email, address, emergency_contact, join_date, status, created_at
       FROM members WHERE id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }

  const paidMap = getMembershipPaidMap();
  const membershipsRaw = db
    .prepare(
      `SELECT ms.id, ms.member_id, ms.plan_id, ms.start_date, ms.end_date, ms.fee_amount, ms.created_at,
              p.name AS plan_name, p.duration_days, p.status AS plan_status
       FROM memberships ms
       JOIN plans p ON p.id = ms.plan_id
       WHERE ms.member_id = ?
       ORDER BY ms.id DESC`
    )
    .all(id) as Array<{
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
  }>;

  const memberships = membershipsRaw.map((ms) => {
    const paidAmount = paidMap.get(ms.id) ?? 0;
    const dueAmount = Math.max(0, Number(ms.fee_amount) - paidAmount);
    return {
      ...ms,
      paid_amount: paidAmount,
      due_amount: dueAmount,
      computed_status: computeMembershipStatus(ms.end_date, today),
      days_remaining: diffDays(today, ms.end_date),
    };
  });

  const totalDue = memberships.reduce((acc, m) => acc + m.due_amount, 0);

  const attendance = db
    .prepare(
      `SELECT a.id, a.checkin_at, a.checkin_date, u.full_name AS recorded_by_name, u.username AS recorded_by_username
       FROM attendance a
       JOIN users u ON u.id = a.recorded_by
       WHERE a.member_id = ?
       ORDER BY a.checkin_at DESC
       LIMIT 90`
    )
    .all(id);

  const payments = db
    .prepare(
      `SELECT p.id, p.membership_id, p.amount, p.method, p.reference_number, p.notes,
              p.paid_at, p.paid_date, p.status,
              pl.name AS plan_name,
              u.full_name AS recorded_by_name
       FROM payments p
       LEFT JOIN memberships ms ON ms.id = p.membership_id
       LEFT JOIN plans pl ON pl.id = ms.plan_id
       JOIN users u ON u.id = p.recorded_by
       WHERE p.member_id = ?
       ORDER BY p.paid_at DESC, p.id DESC`
    )
    .all(id);

  const checkedInToday = Boolean(
    db.prepare('SELECT 1 FROM attendance WHERE member_id = ? AND checkin_date = ?').get(id, today)
  );

  res.json({
    member,
    memberships,
    attendance,
    payments,
    totalDue,
    checkedInToday,
    totalCheckins: attendance.length,
  });
});

const memberSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
  phone: z.string().trim().min(10, 'Phone number must be a valid 10-digit Indian mobile number.'),
  email: z
    .string()
    .trim()
    .max(150)
    .optional()
    .or(z.literal(''))
    .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), 'Please enter a valid email address.'),
  address: z.string().trim().max(300).optional().or(z.literal('')),
  emergency_contact: z.string().trim().max(25).optional().or(z.literal('')),
  join_date: z.string().trim().optional(),
  confirmDuplicate: z.boolean().optional(),
  initial_plan_id: z.number().int().positive().nullable().optional(),
  initial_start_date: z.string().trim().optional(),
});

apiRouter.post('/members', requireAuth, (req: Request, res: Response) => {
  const parsed = memberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const data = parsed.data;
  const phone = normalizeIndianPhone(data.phone);
  if (!phone) {
    res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.' });
    return;
  }

  let emergencyContact: string | null = null;
  if (data.emergency_contact) {
    const normalizedEc = normalizeIndianPhone(data.emergency_contact);
    if (!normalizedEc) {
      res.status(400).json({ error: 'Emergency contact must be a valid 10-digit Indian mobile number.' });
      return;
    }
    emergencyContact = normalizedEc;
  }

  const joinDate = data.join_date && isValidDateStr(data.join_date) ? data.join_date : getISTDateStr();
  if (data.join_date && !isValidDateStr(data.join_date)) {
    res.status(400).json({ error: 'Join date must be a valid date (YYYY-MM-DD).' });
    return;
  }

  const db = getDb();

  // Duplicate phone warning check
  const existing = db
    .prepare('SELECT id, name, phone, status FROM members WHERE phone = ?')
    .all(phone) as Array<{ id: number; name: string; phone: string; status: string }>;

  if (existing.length > 0 && !data.confirmDuplicate) {
    res.status(409).json({
      warning: 'duplicate_phone',
      error: `Phone number ${phone} is already registered to ${existing[0].name}. Confirm to create another record anyway.`,
      existingMembers: existing,
    });
    return;
  }

  // Optional initial plan validation
  let planToAssign: { id: number; name: string; duration_days: number; fee: number; status: string } | undefined;
  let startDate = data.initial_start_date && isValidDateStr(data.initial_start_date) ? data.initial_start_date : joinDate;
  if (data.initial_plan_id) {
    planToAssign = db
      .prepare('SELECT id, name, duration_days, fee, status FROM plans WHERE id = ?')
      .get(data.initial_plan_id) as typeof planToAssign;
    if (!planToAssign) {
      res.status(400).json({ error: 'Selected membership plan was not found.' });
      return;
    }
    if (planToAssign.status !== 'active') {
      res.status(400).json({ error: 'Deactivated plans cannot be assigned to new members.' });
      return;
    }
  }

  const nowTs = getISTTimestamp();
  const createTx = db.transaction(() => {
    const memberId = Number(
      db
        .prepare(
          `INSERT INTO members (name, phone, email, address, emergency_contact, join_date, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?)`
        )
        .run(
          data.name,
          phone,
          data.email || null,
          data.address || null,
          emergencyContact,
          joinDate,
          nowTs
        ).lastInsertRowid
    );

    logAudit(db, {
      userId: req.user!.id,
      action: 'MEMBER_CREATE',
      entityType: 'Member',
      entityId: memberId,
      details: `Registered member ${data.name} (${phone})${existing.length > 0 ? ' [confirmed duplicate phone]' : ''}.`,
    });

    if (planToAssign) {
      const endDate = addDaysToDateStr(startDate, planToAssign.duration_days);
      const msId = Number(
        db
          .prepare(
            `INSERT INTO memberships (member_id, plan_id, start_date, end_date, fee_amount, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(memberId, planToAssign.id, startDate, endDate, planToAssign.fee, nowTs).lastInsertRowid
      );
      logAudit(db, {
        userId: req.user!.id,
        action: 'MEMBERSHIP_ASSIGN',
        entityType: 'Membership',
        entityId: msId,
        details: `Assigned ${planToAssign.name} plan (${startDate} to ${endDate}, ₹${planToAssign.fee}) to ${data.name}.`,
      });
    }

    return memberId;
  });

  const memberId = createTx();
  res.status(201).json({ id: memberId, message: 'Member registered successfully.' });
});

apiRouter.put('/members/:id', requireAuth, (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid member ID.' });
    return;
  }

  const parsed = memberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const current = db.prepare('SELECT * FROM members WHERE id = ?').get(id) as
    | { id: number; name: string; phone: string; join_date: string }
    | undefined;
  if (!current) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }

  const data = parsed.data;
  const phone = normalizeIndianPhone(data.phone);
  if (!phone) {
    res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number starting with 6–9.' });
    return;
  }

  let emergencyContact: string | null = null;
  if (data.emergency_contact) {
    const normalizedEc = normalizeIndianPhone(data.emergency_contact);
    if (!normalizedEc) {
      res.status(400).json({ error: 'Emergency contact must be a valid 10-digit Indian mobile number.' });
      return;
    }
    emergencyContact = normalizedEc;
  }

  const joinDate = data.join_date && isValidDateStr(data.join_date) ? data.join_date : current.join_date;

  const existing = db
    .prepare('SELECT id, name, phone, status FROM members WHERE phone = ? AND id != ?')
    .all(phone, id) as Array<{ id: number; name: string; phone: string; status: string }>;

  if (existing.length > 0 && !data.confirmDuplicate) {
    res.status(409).json({
      warning: 'duplicate_phone',
      error: `Phone number ${phone} is already used by ${existing[0].name}. Confirm to save anyway.`,
      existingMembers: existing,
    });
    return;
  }

  db.prepare(
    `UPDATE members
     SET name = ?, phone = ?, email = ?, address = ?, emergency_contact = ?, join_date = ?
     WHERE id = ?`
  ).run(data.name, phone, data.email || null, data.address || null, emergencyContact, joinDate, id);

  logAudit(db, {
    userId: req.user!.id,
    action: 'MEMBER_UPDATE',
    entityType: 'Member',
    entityId: id,
    details: `Updated member profile for ${data.name} (${phone}).`,
  });

  res.json({ ok: true, message: 'Member details updated.' });
});

apiRouter.patch('/members/:id/status', requireAuth, (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid member ID.' });
    return;
  }

  const statusParsed = z.enum(['active', 'inactive']).safeParse(req.body?.status);
  if (!statusParsed.success) {
    res.status(400).json({ error: 'Status must be active or inactive.' });
    return;
  }

  const db = getDb();
  const member = db.prepare('SELECT id, name, status FROM members WHERE id = ?').get(id) as
    | { id: number; name: string; status: string }
    | undefined;
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }

  const nextStatus = statusParsed.data;
  db.prepare('UPDATE members SET status = ? WHERE id = ?').run(nextStatus, id);

  logAudit(db, {
    userId: req.user!.id,
    action: nextStatus === 'inactive' ? 'MEMBER_DEACTIVATE' : 'MEMBER_REACTIVATE',
    entityType: 'Member',
    entityId: id,
    details: `Changed member ${member.name} status from ${member.status} to ${nextStatus}.`,
  });

  res.json({ ok: true, status: nextStatus });
});

// ─────────────────────────────────────────────────────────────────────────────
// PLANS & MEMBERSHIP ASSIGNMENT ROUTES
// ─────────────────────────────────────────────────────────────────────────────

apiRouter.get('/plans', requireAuth, (req: Request, res: Response) => {
  const db = getDb();
  const today = getISTDateStr();
  const includeInactive = req.query.activeOnly !== 'true';

  const plans = db
    .prepare(
      `SELECT id, name, duration_days, fee, description, status, created_at
       FROM plans
       ${includeInactive ? '' : "WHERE status = 'active'"}
       ORDER BY status ASC, duration_days ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    duration_days: number;
    fee: number;
    description: string | null;
    status: 'active' | 'inactive';
    created_at: string;
  }>;

  const memberships = db
    .prepare('SELECT plan_id, end_date FROM memberships')
    .all() as Array<{ plan_id: number; end_date: string }>;

  const activeCountMap = new Map<number, number>();
  const totalCountMap = new Map<number, number>();
  for (const ms of memberships) {
    totalCountMap.set(ms.plan_id, (totalCountMap.get(ms.plan_id) ?? 0) + 1);
    if (computeMembershipStatus(ms.end_date, today) !== 'expired') {
      activeCountMap.set(ms.plan_id, (activeCountMap.get(ms.plan_id) ?? 0) + 1);
    }
  }

  res.json({
    plans: plans.map((p) => ({
      ...p,
      active_memberships: activeCountMap.get(p.id) ?? 0,
      total_assignments: totalCountMap.get(p.id) ?? 0,
    })),
  });
});

const planSchema = z.object({
  name: z.string().trim().min(2, 'Plan name must be at least 2 characters.').max(80),
  duration_days: z.coerce.number().int('Duration must be a whole number of days.').min(1, 'Duration must be at least 1 day.').max(3650),
  fee: z.coerce.number().min(0, 'Fee cannot be negative.').max(1000000),
  description: z.string().trim().max(300).optional().or(z.literal('')),
});

apiRouter.post('/plans', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const duplicate = db.prepare('SELECT id FROM plans WHERE LOWER(name) = LOWER(?)').get(parsed.data.name);
  if (duplicate) {
    res.status(409).json({ error: 'A plan with that name already exists.' });
    return;
  }

  const id = Number(
    db
      .prepare(
        `INSERT INTO plans (name, duration_days, fee, description, status, created_at)
         VALUES (?, ?, ?, ?, 'active', ?)`
      )
      .run(
        parsed.data.name,
        parsed.data.duration_days,
        parsed.data.fee,
        parsed.data.description || null,
        getISTTimestamp()
      ).lastInsertRowid
  );

  logAudit(db, {
    userId: req.user!.id,
    action: 'PLAN_CREATE',
    entityType: 'Plan',
    entityId: id,
    details: `Created plan ${parsed.data.name} (${parsed.data.duration_days} days, ₹${parsed.data.fee}).`,
  });

  res.status(201).json({ id, message: 'Membership plan created.' });
});

apiRouter.put('/plans/:id', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid plan ID.' });
    return;
  }
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const plan = db.prepare('SELECT id, name FROM plans WHERE id = ?').get(id) as
    | { id: number; name: string }
    | undefined;
  if (!plan) {
    res.status(404).json({ error: 'Plan not found.' });
    return;
  }

  const duplicate = db
    .prepare('SELECT id FROM plans WHERE LOWER(name) = LOWER(?) AND id != ?')
    .get(parsed.data.name, id);
  if (duplicate) {
    res.status(409).json({ error: 'Another plan with that name already exists.' });
    return;
  }

  db.prepare(
    `UPDATE plans SET name = ?, duration_days = ?, fee = ?, description = ? WHERE id = ?`
  ).run(parsed.data.name, parsed.data.duration_days, parsed.data.fee, parsed.data.description || null, id);

  logAudit(db, {
    userId: req.user!.id,
    action: 'PLAN_UPDATE',
    entityType: 'Plan',
    entityId: id,
    details: `Updated plan ${parsed.data.name} (${parsed.data.duration_days} days, ₹${parsed.data.fee}).`,
  });

  res.json({ ok: true, message: 'Plan updated successfully.' });
});

apiRouter.patch('/plans/:id/status', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid plan ID.' });
    return;
  }
  const statusParsed = z.enum(['active', 'inactive']).safeParse(req.body?.status);
  if (!statusParsed.success) {
    res.status(400).json({ error: 'Status must be active or inactive.' });
    return;
  }

  const db = getDb();
  const plan = db.prepare('SELECT id, name, status FROM plans WHERE id = ?').get(id) as
    | { id: number; name: string; status: string }
    | undefined;
  if (!plan) {
    res.status(404).json({ error: 'Plan not found.' });
    return;
  }

  db.prepare('UPDATE plans SET status = ? WHERE id = ?').run(statusParsed.data, id);

  logAudit(db, {
    userId: req.user!.id,
    action: statusParsed.data === 'inactive' ? 'PLAN_DEACTIVATE' : 'PLAN_ACTIVATE',
    entityType: 'Plan',
    entityId: id,
    details: `Plan ${plan.name} set to ${statusParsed.data}.`,
  });

  res.json({ ok: true, status: statusParsed.data });
});

const assignMembershipSchema = z.object({
  member_id: z.coerce.number().int().positive(),
  plan_id: z.coerce.number().int().positive(),
  start_date: z.string().trim().refine(isValidDateStr, 'Start date must be a valid date (YYYY-MM-DD).'),
});

apiRouter.post('/memberships', requireAuth, (req: Request, res: Response) => {
  const parsed = assignMembershipSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const member = db.prepare('SELECT id, name, status FROM members WHERE id = ?').get(parsed.data.member_id) as
    | { id: number; name: string; status: string }
    | undefined;
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  if (member.status !== 'active') {
    res.status(400).json({ error: 'Cannot assign a plan to an inactive member. Reactivate the member first.' });
    return;
  }

  const plan = db
    .prepare('SELECT id, name, duration_days, fee, status FROM plans WHERE id = ?')
    .get(parsed.data.plan_id) as
    | { id: number; name: string; duration_days: number; fee: number; status: string }
    | undefined;
  if (!plan) {
    res.status(404).json({ error: 'Membership plan not found.' });
    return;
  }
  if (plan.status !== 'active') {
    res.status(400).json({ error: 'Deactivated plans cannot be assigned to new memberships.' });
    return;
  }

  const endDate = addDaysToDateStr(parsed.data.start_date, plan.duration_days);
  if (endDate < parsed.data.start_date) {
    res.status(400).json({ error: 'Membership end date cannot be earlier than start date.' });
    return;
  }

  const id = Number(
    db
      .prepare(
        `INSERT INTO memberships (member_id, plan_id, start_date, end_date, fee_amount, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(member.id, plan.id, parsed.data.start_date, endDate, plan.fee, getISTTimestamp()).lastInsertRowid
  );

  logAudit(db, {
    userId: req.user!.id,
    action: 'MEMBERSHIP_ASSIGN',
    entityType: 'Membership',
    entityId: id,
    details: `Assigned ${plan.name} plan (${parsed.data.start_date} to ${endDate}, ₹${plan.fee}) to ${member.name}.`,
  });

  res.status(201).json({
    id,
    end_date: endDate,
    fee_amount: plan.fee,
    status: computeMembershipStatus(endDate),
    message: `Assigned ${plan.name} until ${endDate}.`,
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// ATTENDANCE ROUTES
// ─────────────────────────────────────────────────────────────────────────────

apiRouter.get('/attendance', requireAuth, (req: Request, res: Response) => {
  const db = getDb();
  const today = getISTDateStr();
  const dateFilter = String(req.query.date ?? '').trim();
  const fromDate = String(req.query.from ?? '').trim();
  const toDate = String(req.query.to ?? '').trim();
  const q = String(req.query.q ?? '').trim();

  const clauses: string[] = [];
  const params: unknown[] = [];

  if (dateFilter && isValidDateStr(dateFilter)) {
    clauses.push('a.checkin_date = ?');
    params.push(dateFilter);
  } else {
    if (fromDate && isValidDateStr(fromDate)) {
      clauses.push('a.checkin_date >= ?');
      params.push(fromDate);
    }
    if (toDate && isValidDateStr(toDate)) {
      clauses.push('a.checkin_date <= ?');
      params.push(toDate);
    }
  }

  if (q) {
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 3) {
      clauses.push('(m.name LIKE ? OR m.phone LIKE ?)');
      params.push(`%${q}%`, `%${digits}%`);
    } else {
      clauses.push('(m.name LIKE ? OR m.phone LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

  const records = db
    .prepare(
      `SELECT a.id, a.member_id, a.checkin_at, a.checkin_date,
              m.name AS member_name, m.phone AS member_phone, m.status AS member_status,
              u.full_name AS recorded_by_name, u.username AS recorded_by_username
       FROM attendance a
       JOIN members m ON m.id = a.member_id
       JOIN users u ON u.id = a.recorded_by
       ${whereSql}
       ORDER BY a.checkin_at DESC
       LIMIT 300`
    )
    .all(...params);

  const todayTotal = (
    db.prepare('SELECT COUNT(*) AS c FROM attendance WHERE checkin_date = ?').get(today) as { c: number }
  ).c;

  const dailySummary = db
    .prepare(
      `SELECT checkin_date, COUNT(*) AS count
       FROM attendance
       GROUP BY checkin_date
       ORDER BY checkin_date DESC
       LIMIT 7`
    )
    .all();

  res.json({
    todayIST: today,
    todayTotal,
    filteredTotal: records.length,
    records,
    dailySummary,
  });
});

apiRouter.post('/attendance', requireAuth, (req: Request, res: Response) => {
  const parsed = z.object({ member_id: z.coerce.number().int().positive() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please select a valid member.' });
    return;
  }

  const db = getDb();
  const member = db
    .prepare('SELECT id, name, phone, status FROM members WHERE id = ?')
    .get(parsed.data.member_id) as { id: number; name: string; phone: string; status: string } | undefined;

  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }
  if (member.status !== 'active') {
    res.status(400).json({ error: `${member.name} is inactive and cannot check in. Reactivate the profile first.` });
    return;
  }

  const today = getISTDateStr();
  const existing = db
    .prepare('SELECT id, checkin_at FROM attendance WHERE member_id = ? AND checkin_date = ?')
    .get(member.id, today) as { id: number; checkin_at: string } | undefined;

  if (existing) {
    res.status(409).json({
      error: `${member.name} has already checked in today (IST). Only 1 check-in per member per day is allowed.`,
      existingCheckinAt: existing.checkin_at,
    });
    return;
  }

  const nowTs = getISTTimestamp();
  try {
    const id = Number(
      db
        .prepare(
          `INSERT INTO attendance (member_id, checkin_at, checkin_date, recorded_by)
           VALUES (?, ?, ?, ?)`
        )
        .run(member.id, nowTs, today, req.user!.id).lastInsertRowid
    );

    logAudit(db, {
      userId: req.user!.id,
      action: 'ATTENDANCE_CHECKIN',
      entityType: 'Attendance',
      entityId: id,
      details: `Recorded check-in for ${member.name} on ${today}.`,
    });

    res.status(201).json({
      id,
      checkin_at: nowTs,
      checkin_date: today,
      message: `${member.name} checked in successfully.`,
    });
  } catch {
    res.status(409).json({
      error: `${member.name} has already checked in today (IST).`,
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PAYMENTS & DUES ROUTES
// ─────────────────────────────────────────────────────────────────────────────

apiRouter.get('/payments/member-memberships/:memberId', requireAuth, (req: Request, res: Response) => {
  const memberId = parsePositiveIntId(String(req.params.memberId));
  if (!memberId) {
    res.status(400).json({ error: 'Invalid member ID.' });
    return;
  }

  const db = getDb();
  const today = getISTDateStr();
  const paidMap = getMembershipPaidMap();
  const rows = db
    .prepare(
      `SELECT ms.id, ms.start_date, ms.end_date, ms.fee_amount, p.name AS plan_name
       FROM memberships ms
       JOIN plans p ON p.id = ms.plan_id
       WHERE ms.member_id = ?
       ORDER BY ms.id DESC`
    )
    .all(memberId) as Array<{
    id: number;
    start_date: string;
    end_date: string;
    fee_amount: number;
    plan_name: string;
  }>;

  res.json({
    memberships: rows.map((r) => {
      const paid = paidMap.get(r.id) ?? 0;
      return {
        ...r,
        paid_amount: paid,
        due_amount: Math.max(0, Number(r.fee_amount) - paid),
        computed_status: computeMembershipStatus(r.end_date, today),
      };
    }),
  });
});

apiRouter.get('/payments', requireAuth, (req: Request, res: Response) => {
  const db = getDb();
  const q = String(req.query.q ?? '').trim();
  const method = String(req.query.method ?? '').trim();
  const status = String(req.query.status ?? '').trim();
  const fromDate = String(req.query.from ?? '').trim();
  const toDate = String(req.query.to ?? '').trim();

  const clauses: string[] = [];
  const params: unknown[] = [];

  if (q) {
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 3) {
      clauses.push('(m.name LIKE ? OR m.phone LIKE ? OR COALESCE(p.reference_number, \'\') LIKE ?)');
      params.push(`%${q}%`, `%${digits}%`, `%${q}%`);
    } else {
      clauses.push('(m.name LIKE ? OR COALESCE(p.reference_number, \'\') LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
  }
  if (method && (PAYMENT_METHODS as readonly string[]).includes(method)) {
    clauses.push('p.method = ?');
    params.push(method);
  }
  if (status && (PAYMENT_STATUSES as readonly string[]).includes(status)) {
    clauses.push('p.status = ?');
    params.push(status);
  }
  if (fromDate && isValidDateStr(fromDate)) {
    clauses.push('p.paid_date >= ?');
    params.push(fromDate);
  }
  if (toDate && isValidDateStr(toDate)) {
    clauses.push('p.paid_date <= ?');
    params.push(toDate);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

  const payments = db
    .prepare(
      `SELECT p.id, p.member_id, p.membership_id, p.amount, p.method, p.reference_number,
              p.notes, p.paid_at, p.paid_date, p.status,
              m.name AS member_name, m.phone AS member_phone,
              pl.name AS plan_name,
              u.full_name AS recorded_by_name
       FROM payments p
       JOIN members m ON m.id = p.member_id
       LEFT JOIN memberships ms ON ms.id = p.membership_id
       LEFT JOIN plans pl ON pl.id = ms.plan_id
       JOIN users u ON u.id = p.recorded_by
       ${whereSql}
       ORDER BY p.paid_at DESC, p.id DESC`
    )
    .all(...params) as Array<{
    id: number;
    amount: number;
    status: string;
    [key: string]: unknown;
  }>;

  let collectedTotal = 0;
  let refundedTotal = 0;
  let pendingEntryTotal = 0;
  for (const pay of payments) {
    if (pay.status === 'paid' || pay.status === 'partial') collectedTotal += Number(pay.amount);
    else if (pay.status === 'refunded') refundedTotal += Number(pay.amount);
    else if (pay.status === 'pending') pendingEntryTotal += Number(pay.amount);
  }

  // Dues ledger computed dynamically across all memberships
  const paidMap = getMembershipPaidMap();
  const membershipsForDues = db
    .prepare(
      `SELECT ms.id, ms.member_id, ms.fee_amount, ms.start_date, ms.end_date,
              m.name AS member_name, m.phone AS member_phone, m.status AS member_status,
              pl.name AS plan_name
       FROM memberships ms
       JOIN members m ON m.id = ms.member_id
       JOIN plans pl ON pl.id = ms.plan_id
       ORDER BY ms.end_date ASC`
    )
    .all() as Array<{
    id: number;
    member_id: number;
    fee_amount: number;
    start_date: string;
    end_date: string;
    member_name: string;
    member_phone: string;
    member_status: string;
    plan_name: string;
  }>;

  const duesList = membershipsForDues
    .map((ms) => {
      const paidAmount = paidMap.get(ms.id) ?? 0;
      const dueAmount = Math.max(0, Number(ms.fee_amount) - paidAmount);
      return {
        membership_id: ms.id,
        member_id: ms.member_id,
        member_name: ms.member_name,
        member_phone: ms.member_phone,
        member_status: ms.member_status,
        plan_name: ms.plan_name,
        start_date: ms.start_date,
        end_date: ms.end_date,
        fee_amount: Number(ms.fee_amount),
        paid_amount: paidAmount,
        due_amount: dueAmount,
      };
    })
    .filter((d) => d.due_amount > 0);

  const totalOutstandingDues = duesList.reduce((acc, d) => acc + d.due_amount, 0);

  res.json({
    payments,
    duesList,
    summary: {
      count: payments.length,
      collectedTotal,
      refundedTotal,
      pendingEntryTotal,
      totalOutstandingDues,
    },
  });
});

const createPaymentSchema = z.object({
  member_id: z.coerce.number().int().positive('Please select a member.'),
  membership_id: z.coerce.number().int().positive().nullable().optional(),
  amount: z.coerce.number().positive('Payment amount must be greater than ₹0.').max(1000000),
  method: z.enum(PAYMENT_METHODS),
  status: z.enum(PAYMENT_STATUSES).default('paid'),
  reference_number: z.string().trim().max(80).optional().or(z.literal('')),
  notes: z.string().trim().max(300).optional().or(z.literal('')),
  paid_date: z.string().trim().optional(),
});

apiRouter.post('/payments', requireAuth, (req: Request, res: Response) => {
  const parsed = createPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const data = parsed.data;
  const member = db.prepare('SELECT id, name FROM members WHERE id = ?').get(data.member_id) as
    | { id: number; name: string }
    | undefined;
  if (!member) {
    res.status(404).json({ error: 'Member not found.' });
    return;
  }

  if (data.membership_id) {
    const ms = db
      .prepare('SELECT id, member_id FROM memberships WHERE id = ?')
      .get(data.membership_id) as { id: number; member_id: number } | undefined;
    if (!ms || ms.member_id !== member.id) {
      res.status(400).json({ error: 'Selected membership does not belong to this member.' });
      return;
    }
  }

  const today = getISTDateStr();
  const paidDate = data.paid_date && isValidDateStr(data.paid_date) ? data.paid_date : today;
  const nowTime = getISTTimestamp().slice(11, 19);
  const paidAt = `${paidDate}T${nowTime}+05:30`;

  const id = Number(
    db
      .prepare(
        `INSERT INTO payments (member_id, membership_id, amount, method, reference_number, notes, paid_at, paid_date, status, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        member.id,
        data.membership_id ?? null,
        data.amount,
        data.method,
        data.reference_number || null,
        data.notes || null,
        paidAt,
        paidDate,
        data.status,
        req.user!.id
      ).lastInsertRowid
  );

  logAudit(db, {
    userId: req.user!.id,
    action: 'PAYMENT_RECORD',
    entityType: 'Payment',
    entityId: id,
    details: `Recorded ₹${data.amount} (${data.method}, ${data.status}) for ${member.name}.`,
  });

  res.status(201).json({ id, message: 'Payment recorded successfully.' });
});

const editPaymentSchema = z.object({
  amount: z.coerce.number().positive('Payment amount must be greater than ₹0.').max(1000000),
  method: z.enum(PAYMENT_METHODS),
  status: z.enum(PAYMENT_STATUSES),
  reference_number: z.string().trim().max(80).optional().or(z.literal('')),
  notes: z.string().trim().max(300).optional().or(z.literal('')),
  reason: z.string().trim().min(3, 'Please provide a brief audit reason (min 3 characters).').max(250),
});

apiRouter.put('/payments/:id', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid payment ID.' });
    return;
  }

  const parsed = editPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const prev = db
    .prepare(
      `SELECT p.id, p.amount, p.method, p.status, p.reference_number, p.notes, m.name AS member_name
       FROM payments p JOIN members m ON m.id = p.member_id
       WHERE p.id = ?`
    )
    .get(id) as
    | {
        id: number;
        amount: number;
        method: string;
        status: string;
        reference_number: string | null;
        notes: string | null;
        member_name: string;
      }
    | undefined;

  if (!prev) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }

  const data = parsed.data;
  db.prepare(
    `UPDATE payments
     SET amount = ?, method = ?, status = ?, reference_number = ?, notes = ?
     WHERE id = ?`
  ).run(data.amount, data.method, data.status, data.reference_number || null, data.notes || null, id);

  const action = data.status === 'refunded' && prev.status !== 'refunded' ? 'PAYMENT_REVERSE' : 'PAYMENT_EDIT';
  logAudit(db, {
    userId: req.user!.id,
    action,
    entityType: 'Payment',
    entityId: id,
    details: `${prev.member_name}: ₹${prev.amount}/${prev.method}/${prev.status} → ₹${data.amount}/${data.method}/${data.status}. Reason: ${data.reason}`,
  });

  res.json({ ok: true, message: 'Payment updated and logged in audit trail.' });
});

// ─────────────────────────────────────────────────────────────────────────────
// REPORTS & CSV EXPORT
// ─────────────────────────────────────────────────────────────────────────────

function buildReport(type: string, query: Request['query']) {
  const db = getDb();
  const today = getISTDateStr();
  const from = String(query.from ?? '').trim();
  const to = String(query.to ?? '').trim();
  const status = String(query.status ?? 'all').trim().toLowerCase();

  if (type === 'members') {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (status === 'active' || status === 'inactive') {
      clauses.push('m.status = ?');
      params.push(status);
    }
    if (from && isValidDateStr(from)) {
      clauses.push('m.join_date >= ?');
      params.push(from);
    }
    if (to && isValidDateStr(to)) {
      clauses.push('m.join_date <= ?');
      params.push(to);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT m.id, m.name, m.phone, m.email, m.join_date, m.status,
                COALESCE(p.name, 'None') AS plan_name,
                ms.end_date
         FROM members m
         LEFT JOIN memberships ms ON ms.id = (SELECT MAX(id) FROM memberships WHERE member_id = m.id)
         LEFT JOIN plans p ON p.id = ms.plan_id
         ${whereSql}
         ORDER BY m.join_date DESC, m.id DESC`
      )
      .all(...params) as Array<{
      id: number;
      name: string;
      phone: string;
      email: string | null;
      join_date: string;
      status: string;
      plan_name: string;
      end_date: string | null;
    }>;

    const activeCount = rows.filter((r) => r.status === 'active').length;
    return {
      title: 'Member Directory Report',
      columns: ['ID', 'Name', 'Phone', 'Email', 'Joined', 'Plan', 'Expiry', 'Status'],
      rows: rows.map((r) => [
        r.id,
        r.name,
        r.phone,
        r.email ?? '',
        r.join_date,
        r.plan_name,
        r.end_date ?? '-',
        r.status === 'active' ? 'Active' : 'Inactive',
      ]),
      summary: {
        totalRecords: rows.length,
        activeCount,
        inactiveCount: rows.length - activeCount,
      },
    };
  }

  if (type === 'attendance') {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (from && isValidDateStr(from)) {
      clauses.push('a.checkin_date >= ?');
      params.push(from);
    }
    if (to && isValidDateStr(to)) {
      clauses.push('a.checkin_date <= ?');
      params.push(to);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT a.id, a.checkin_date, a.checkin_at, m.name AS member_name, m.phone,
                u.full_name AS recorded_by
         FROM attendance a
         JOIN members m ON m.id = a.member_id
         JOIN users u ON u.id = a.recorded_by
         ${whereSql}
         ORDER BY a.checkin_at DESC`
      )
      .all(...params) as Array<{
      id: number;
      checkin_date: string;
      checkin_at: string;
      member_name: string;
      phone: string;
      recorded_by: string;
    }>;

    const uniqueMembers = new Set(rows.map((r) => r.phone)).size;
    const uniqueDays = new Set(rows.map((r) => r.checkin_date)).size;
    return {
      title: 'Attendance Report (IST)',
      columns: ['ID', 'Date (IST)', 'Time (IST)', 'Member', 'Phone', 'Recorded By'],
      rows: rows.map((r) => [
        r.id,
        r.checkin_date,
        r.checkin_at.slice(11, 16),
        r.member_name,
        r.phone,
        r.recorded_by,
      ]),
      summary: {
        totalCheckins: rows.length,
        uniqueMembers,
        uniqueDays,
        avgPerDay: uniqueDays > 0 ? Number((rows.length / uniqueDays).toFixed(1)) : 0,
      },
    };
  }

  if (type === 'expiry') {
    const paidMap = getMembershipPaidMap();
    const raw = db
      .prepare(
        `SELECT ms.id, m.name AS member_name, m.phone, m.status AS member_status,
                p.name AS plan_name, ms.start_date, ms.end_date, ms.fee_amount
         FROM memberships ms
         JOIN members m ON m.id = ms.member_id
         JOIN plans p ON p.id = ms.plan_id
         WHERE ms.id IN (SELECT MAX(id) FROM memberships GROUP BY member_id)
         ORDER BY ms.end_date ASC`
      )
      .all() as Array<{
      id: number;
      member_name: string;
      phone: string;
      member_status: string;
      plan_name: string;
      start_date: string;
      end_date: string;
      fee_amount: number;
    }>;

    const enriched = raw
      .map((r) => {
        const computed = computeMembershipStatus(r.end_date, today);
        const daysLeft = diffDays(today, r.end_date);
        const due = Math.max(0, Number(r.fee_amount) - (paidMap.get(r.id) ?? 0));
        return { ...r, computed, daysLeft, due };
      })
      .filter((r) => {
        if (status !== 'all' && r.computed !== status) return false;
        if (from && isValidDateStr(from) && r.end_date < from) return false;
        if (to && isValidDateStr(to) && r.end_date > to) return false;
        return true;
      });

    const labelMap: Record<string, string> = {
      active: 'Active',
      due_for_renewal: 'Due for Renewal',
      expired: 'Expired',
    };

    return {
      title: 'Membership Expiry Report (7-Day Window)',
      columns: ['Member', 'Phone', 'Plan', 'Start Date', 'End Date', 'Days Left', 'Balance Due (₹)', 'Status'],
      rows: enriched.map((r) => [
        r.member_name,
        r.phone,
        r.plan_name,
        r.start_date,
        r.end_date,
        r.daysLeft,
        r.due,
        labelMap[r.computed] ?? r.computed,
      ]),
      summary: {
        totalMemberships: enriched.length,
        activeCount: enriched.filter((r) => r.computed === 'active').length,
        dueCount: enriched.filter((r) => r.computed === 'due_for_renewal').length,
        expiredCount: enriched.filter((r) => r.computed === 'expired').length,
        totalDue: enriched.reduce((a, b) => a + b.due, 0),
      },
    };
  }

  if (type === 'payments') {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (status && (PAYMENT_STATUSES as readonly string[]).includes(status)) {
      clauses.push('p.status = ?');
      params.push(status);
    }
    if (from && isValidDateStr(from)) {
      clauses.push('p.paid_date >= ?');
      params.push(from);
    }
    if (to && isValidDateStr(to)) {
      clauses.push('p.paid_date <= ?');
      params.push(to);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT p.id, p.paid_date, m.name AS member_name, m.phone,
                COALESCE(pl.name, 'General') AS plan_name,
                p.method, p.reference_number, p.amount, p.status,
                u.full_name AS recorded_by
         FROM payments p
         JOIN members m ON m.id = p.member_id
         LEFT JOIN memberships ms ON ms.id = p.membership_id
         LEFT JOIN plans pl ON pl.id = ms.plan_id
         JOIN users u ON u.id = p.recorded_by
         ${whereSql}
         ORDER BY p.paid_date DESC, p.id DESC`
      )
      .all(...params) as Array<{
      id: number;
      paid_date: string;
      member_name: string;
      phone: string;
      plan_name: string;
      method: string;
      reference_number: string | null;
      amount: number;
      status: string;
      recorded_by: string;
    }>;

    const collected = rows
      .filter((r) => r.status === 'paid' || r.status === 'partial')
      .reduce((a, b) => a + Number(b.amount), 0);
    const refunded = rows
      .filter((r) => r.status === 'refunded')
      .reduce((a, b) => a + Number(b.amount), 0);
    const pending = rows
      .filter((r) => r.status === 'pending')
      .reduce((a, b) => a + Number(b.amount), 0);

    return {
      title: 'Payment & Revenue Report (INR)',
      columns: ['Receipt #', 'Date (IST)', 'Member', 'Phone', 'Plan', 'Method', 'Reference', 'Amount (₹)', 'Status', 'Recorded By'],
      rows: rows.map((r) => [
        r.id,
        r.paid_date,
        r.member_name,
        r.phone,
        r.plan_name,
        r.method,
        r.reference_number ?? '-',
        r.amount,
        r.status.charAt(0).toUpperCase() + r.status.slice(1),
        r.recorded_by,
      ]),
      summary: {
        totalTransactions: rows.length,
        collectedAmount: collected,
        refundedAmount: refunded,
        pendingAmount: pending,
      },
    };
  }

  return null;
}

apiRouter.get('/reports/:type', requireAuth, (req: Request, res: Response) => {
  const type = String(req.params.type);
  if (type === 'payments' && req.user?.role !== 'admin') {
    res.status(403).json({
      error: 'Financial payment reports are restricted to Administrators.',
    });
    return;
  }

  const report = buildReport(type, req.query);
  if (!report) {
    res.status(404).json({ error: 'Report type not found.' });
    return;
  }

  res.json({ type, generatedAtIST: getISTTimestamp(), ...report });
});

apiRouter.get('/reports/:type/export', requireAuth, (req: Request, res: Response) => {
  const type = String(req.params.type);
  if (type === 'payments' && req.user?.role !== 'admin') {
    res.status(403).json({
      error: 'Financial payment exports are restricted to Administrators.',
    });
    return;
  }

  const report = buildReport(type, req.query);
  if (!report) {
    res.status(404).json({ error: 'Report type not found.' });
    return;
  }

  const lines = [
    report.columns.map(csvCell).join(','),
    ...report.rows.map((row) => row.map(csvCell).join(',')),
  ];
  const csv = lines.join('\r\n');
  const fileName = `shivanshu_fitness_${type}_${getISTDateStr()}.csv`;

  logAudit(getDb(), {
    userId: req.user!.id,
    action: 'REPORT_EXPORT',
    entityType: 'Report',
    entityId: type,
    details: `Exported ${report.title} (${report.rows.length} rows) to CSV.`,
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send(csv);
});

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN SETTINGS, STAFF MANAGEMENT & AUDIT LOGS
// ─────────────────────────────────────────────────────────────────────────────

apiRouter.get('/settings', requireAuth, requireRole('admin'), (_req: Request, res: Response) => {
  const db = getDb();
  const settings = getGymSettings();
  const users = db
    .prepare(
      `SELECT id, username, full_name, role, is_active, created_at
       FROM users ORDER BY id ASC`
    )
    .all();

  res.json({
    settings,
    systemInfo: {
      currency: 'INR (₹)',
      timezone: 'Asia/Kolkata (IST)',
      renewalWindowDays: RENEWAL_WINDOW_DAYS,
      databaseEngine: 'SQLite (WAL Mode, Foreign Keys ON)',
    },
    users,
  });
});

const settingsSchema = z.object({
  gym_name: z.string().trim().min(2).max(120),
  branch_name: z.string().trim().max(150).optional().or(z.literal('')),
  contact_phone: z.string().trim().max(25).optional().or(z.literal('')),
  contact_email: z.string().trim().max(120).optional().or(z.literal('')),
  address: z.string().trim().max(300).optional().or(z.literal('')),
});

apiRouter.put('/settings', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const upsert = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  const tx = db.transaction(() => {
    upsert.run('gym_name', parsed.data.gym_name);
    upsert.run('branch_name', parsed.data.branch_name || '');
    upsert.run('contact_phone', parsed.data.contact_phone || '');
    upsert.run('contact_email', parsed.data.contact_email || '');
    upsert.run('address', parsed.data.address || '');
    logAudit(db, {
      userId: req.user!.id,
      action: 'SETTINGS_UPDATE',
      entityType: 'Settings',
      details: `Updated gym branch details (${parsed.data.gym_name}).`,
    });
  });
  tx();

  res.json({ ok: true, message: 'Gym settings saved.' });
});

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username may only contain letters, numbers, dots, underscores, or hyphens.'),
  full_name: z.string().trim().min(2, 'Full name is required.').max(100),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  role: z.enum(['admin', 'staff']),
});

apiRouter.post('/settings/users', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const parsed = createUserSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(parsed.data.username);
  if (exists) {
    res.status(409).json({ error: 'Username is already taken.' });
    return;
  }

  const id = Number(
    db
      .prepare(
        `INSERT INTO users (username, full_name, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, 1, ?)`
      )
      .run(
        parsed.data.username.toLowerCase(),
        parsed.data.full_name,
        hashPassword(parsed.data.password),
        parsed.data.role,
        getISTTimestamp()
      ).lastInsertRowid
  );

  logAudit(db, {
    userId: req.user!.id,
    action: 'USER_CREATE',
    entityType: 'User',
    entityId: id,
    details: `Created ${parsed.data.role} account '${parsed.data.username}' (${parsed.data.full_name}).`,
  });

  res.status(201).json({ id, message: 'User account created.' });
});

apiRouter.patch('/settings/users/:id/status', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  if (id === req.user!.id) {
    res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
    return;
  }

  const isActive = req.body?.is_active ? 1 : 0;
  const db = getDb();
  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id) as
    | { id: number; username: string }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(isActive, id);
  if (!isActive) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }

  logAudit(db, {
    userId: req.user!.id,
    action: isActive ? 'USER_ACTIVATE' : 'USER_DEACTIVATE',
    entityType: 'User',
    entityId: id,
    details: `Account '${user.username}' ${isActive ? 'activated' : 'deactivated'}.`,
  });

  res.json({ ok: true, is_active: isActive });
});

apiRouter.post('/settings/users/:id/reset-password', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const id = parsePositiveIntId(String(req.params.id));
  if (!id) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const parsed = z.object({ password: z.string().min(8, 'Password must be at least 8 characters.').max(128) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = getDb();
  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(id) as
    | { id: number; username: string }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(parsed.data.password), id);
  if (id !== req.user!.id) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }

  logAudit(db, {
    userId: req.user!.id,
    action: 'USER_PASSWORD_RESET',
    entityType: 'User',
    entityId: id,
    details: `Password reset for account '${user.username}'.`,
  });

  res.json({ ok: true, message: 'Password updated successfully.' });
});

apiRouter.get('/settings/audit-logs', requireAuth, requireRole('admin'), (req: Request, res: Response) => {
  const db = getDb();
  const q = String(req.query.q ?? '').trim();
  const limit = Math.min(200, Math.max(20, Number(req.query.limit) || 100));

  const logs = q
    ? db
        .prepare(
          `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at,
                  COALESCE(u.username, 'system') AS username,
                  COALESCE(u.full_name, 'System') AS full_name
           FROM audit_logs a
           LEFT JOIN users u ON u.id = a.user_id
           WHERE a.action LIKE ? OR a.entity_type LIKE ? OR a.details LIKE ? OR COALESCE(u.username, '') LIKE ?
           ORDER BY a.id DESC
           LIMIT ?`
        )
        .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, limit)
    : db
        .prepare(
          `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at,
                  COALESCE(u.username, 'system') AS username,
                  COALESCE(u.full_name, 'System') AS full_name
           FROM audit_logs a
           LEFT JOIN users u ON u.id = a.user_id
           ORDER BY a.id DESC
           LIMIT ?`
        )
        .all(limit);

  res.json({ logs });
});
