import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { hashPassword, logAudit } from './security';
import { addDaysToDateStr, getISTDateStr, getISTTimestamp } from './time';

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  const customPath = process.env.SQLITE_DB_PATH?.trim();
  const dbPath = customPath
    ? path.resolve(customPath)
    : path.resolve(process.cwd(), 'data', 'shivanshu_fitness.db');

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  initSchema(db);
  seedDatabaseIfEmpty(db);

  dbInstance = db;
  return db;
}

function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'staff')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      address TEXT,
      emergency_contact TEXT,
      join_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_members_phone ON members(phone);
    CREATE INDEX IF NOT EXISTS idx_members_status ON members(status);

    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      duration_days INTEGER NOT NULL CHECK(duration_days > 0),
      fee REAL NOT NULL CHECK(fee >= 0),
      description TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      plan_id INTEGER NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      fee_amount REAL NOT NULL CHECK(fee_amount >= 0),
      created_at TEXT NOT NULL,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (plan_id) REFERENCES plans(id)
    );

    CREATE INDEX IF NOT EXISTS idx_memberships_member ON memberships(member_id);
    CREATE INDEX IF NOT EXISTS idx_memberships_end_date ON memberships(end_date);

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      checkin_at TEXT NOT NULL,
      checkin_date TEXT NOT NULL,
      recorded_by INTEGER NOT NULL,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id),
      UNIQUE(member_id, checkin_date)
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(checkin_date);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      membership_id INTEGER,
      amount REAL NOT NULL CHECK(amount > 0),
      method TEXT NOT NULL CHECK(method IN ('Cash', 'UPI', 'Card', 'Bank Transfer')),
      reference_number TEXT,
      notes TEXT,
      paid_at TEXT NOT NULL,
      paid_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('paid', 'partial', 'pending', 'refunded')),
      recorded_by INTEGER NOT NULL,
      FOREIGN KEY (member_id) REFERENCES members(id),
      FOREIGN KEY (membership_id) REFERENCES memberships(id),
      FOREIGN KEY (recorded_by) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_payments_member ON payments(member_id);
    CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(paid_date);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
  `);
}

function seedDatabaseIfEmpty(db: Database.Database): void {
  const userCount = (db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }).count;
  if (userCount > 0) return;

  const today = getISTDateStr();
  const nowTs = getISTTimestamp();

  const seed = db.transaction(() => {
    // Seed Gym settings
    const upsertSetting = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    upsertSetting.run('gym_name', 'Shivanshu Fitness');
    upsertSetting.run('branch_name', 'Main Branch — Sector 18, Noida');
    upsertSetting.run('contact_phone', '9810012345');
    upsertSetting.run('contact_email', 'desk@shivanshufitness.in');
    upsertSetting.run('address', '2nd Floor, Shakti Plaza, Sector 18, Noida, UP 201301');

    // Seed Admin & Staff accounts
    const adminPassword = process.env.ADMIN_INITIAL_PASSWORD?.trim() || 'Admin@123';
    const insertUser = db.prepare(
      `INSERT INTO users (username, full_name, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    );

    const adminId = Number(
      insertUser.run('admin', 'Shivanshu Verma', hashPassword(adminPassword), 'admin', nowTs).lastInsertRowid
    );
    const staffId = Number(
      insertUser.run('reception', 'Anjali Mehta', hashPassword('Staff@123'), 'staff', nowTs).lastInsertRowid
    );

    // Seed Plans
    const insertPlan = db.prepare(
      `INSERT INTO plans (name, duration_days, fee, description, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const planMonthly = Number(
      insertPlan.run('Monthly', 30, 1500, 'Full gym floor and cardio access for 30 days.', 'active', nowTs).lastInsertRowid
    );
    const planQuarterly = Number(
      insertPlan.run('Quarterly', 90, 4000, '3-month training package with basic fitness assessment.', 'active', nowTs).lastInsertRowid
    );
    const planHalfYearly = Number(
      insertPlan.run('Half-Yearly', 180, 7200, '6-month strength and conditioning access with locker priority.', 'active', nowTs).lastInsertRowid
    );
    const planAnnual = Number(
      insertPlan.run('Annual', 365, 12500, '12-month all-access membership including monthly body composition check.', 'active', nowTs).lastInsertRowid
    );
    insertPlan.run('Summer Promo', 45, 1800, 'Legacy seasonal package kept for historical records only.', 'inactive', nowTs);

    // Helper for timestamp on a given date
    const makeTs = (dateStr: string, timeStr: string) => `${dateStr}T${timeStr}+05:30`;

    // Seed 14 Indian Members distributed across the last 6 months so Growth Chart is realistic
    const memberSeeds: Array<{
      name: string;
      phone: string;
      email: string;
      address: string;
      emergency: string;
      joinOffset: number;
      status: 'active' | 'inactive';
      planId: number;
      planFee: number;
      duration: number;
      startOffset: number;
      paidAmount: number;
      payMethod: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer';
      payStatus: 'paid' | 'partial' | 'pending' | 'refunded';
      ref?: string;
      notes?: string;
    }> = [
      { name: 'Rahul Sharma', phone: '9876543210', email: 'rahul.sharma@gmail.com', address: 'Sector 22, Noida', emergency: '9876500112', joinOffset: -165, status: 'active', planId: planAnnual, planFee: 12500, duration: 365, startOffset: -165, paidAmount: 12500, payMethod: 'UPI', payStatus: 'paid', ref: 'UPI6234890123' },
      { name: 'Priya Verma', phone: '9812345678', email: 'priya.verma@yahoo.in', address: 'Indirapuram, Ghaziabad', emergency: '9812300445', joinOffset: -152, status: 'active', planId: planHalfYearly, planFee: 7200, duration: 180, startOffset: -152, paidAmount: 7200, payMethod: 'Card', payStatus: 'paid', ref: 'POS448120' },
      { name: 'Aman Singh', phone: '9898765432', email: 'aman.singh@outlook.com', address: 'Sector 15, Noida', emergency: '9898700321', joinOffset: -130, status: 'active', planId: planQuarterly, planFee: 4000, duration: 90, startOffset: -86, paidAmount: 4000, payMethod: 'UPI', payStatus: 'paid', ref: 'UPI6289114502', notes: 'Renewed quarterly package' },
      { name: 'Neha Gupta', phone: '9765432109', email: 'neha.gupta@gmail.com', address: 'Vaishali, Ghaziabad', emergency: '9765400789', joinOffset: -115, status: 'active', planId: planAnnual, planFee: 12500, duration: 365, startOffset: -115, paidAmount: 8500, payMethod: 'Bank Transfer', payStatus: 'partial', ref: 'NEFT99218403', notes: 'Balance ₹4,000 promised next cycle' },
      { name: 'Vikas Kumar', phone: '9123456780', email: 'vikas.k@gmail.com', address: 'Sector 62, Noida', emergency: '9123400890', joinOffset: -102, status: 'active', planId: planQuarterly, planFee: 4000, duration: 90, startOffset: -98, paidAmount: 4000, payMethod: 'Cash', payStatus: 'paid' },
      { name: 'Simran Kaur', phone: '9988776655', email: 'simran.kaur@gmail.com', address: 'Mayur Vihar, Delhi', emergency: '9988700221', joinOffset: -85, status: 'active', planId: planQuarterly, planFee: 4000, duration: 90, startOffset: -85, paidAmount: 4000, payMethod: 'UPI', payStatus: 'paid', ref: 'UPI7012334455' },
      { name: 'Rohan Malhotra', phone: '9811223344', email: 'rohan.m@gmail.com', address: 'Sector 18, Noida', emergency: '9811200998', joinOffset: -68, status: 'active', planId: planHalfYearly, planFee: 7200, duration: 180, startOffset: -68, paidAmount: 7200, payMethod: 'Card', payStatus: 'paid', ref: 'POS891002' },
      { name: 'Ananya Iyer', phone: '9711002233', email: 'ananya.iyer@gmail.com', address: 'Sector 44, Noida', emergency: '9711009988', joinOffset: -54, status: 'active', planId: planQuarterly, planFee: 4000, duration: 90, startOffset: -54, paidAmount: 2500, payMethod: 'UPI', payStatus: 'partial', ref: 'UPI7190023112', notes: 'First installment paid' },
      { name: 'Siddharth Joshi', phone: '9650443322', email: 'sid.joshi@gmail.com', address: 'Sector 19, Noida', emergency: '9650400110', joinOffset: -39, status: 'active', planId: planMonthly, planFee: 1500, duration: 30, startOffset: -27, paidAmount: 1500, payMethod: 'Cash', payStatus: 'paid' },
      { name: 'Kavita Nair', phone: '9820112244', email: 'kavita.nair@gmail.com', address: 'Sector 50, Noida', emergency: '9820100776', joinOffset: -22, status: 'active', planId: planHalfYearly, planFee: 7200, duration: 180, startOffset: -22, paidAmount: 7200, payMethod: 'UPI', payStatus: 'paid', ref: 'UPI8801239912' },
      { name: 'Arjun Patel', phone: '9910556677', email: 'arjun.patel@gmail.com', address: 'Sector 12, Noida', emergency: '9910500334', joinOffset: -14, status: 'active', planId: planMonthly, planFee: 1500, duration: 30, startOffset: -14, paidAmount: 1500, payMethod: 'UPI', payStatus: 'paid', ref: 'UPI9910443211' },
      { name: 'Meera Reddy', phone: '9871122334', email: 'meera.reddy@gmail.com', address: 'Sector 27, Noida', emergency: '9871100554', joinOffset: -9, status: 'active', planId: planAnnual, planFee: 12500, duration: 365, startOffset: -9, paidAmount: 12500, payMethod: 'Bank Transfer', payStatus: 'paid', ref: 'IMPS33221109', notes: 'Annual upfront' },
      { name: 'Karan Thakur', phone: '9891223345', email: 'karan.t@gmail.com', address: 'Sector 34, Noida', emergency: '9891200881', joinOffset: -4, status: 'active', planId: planMonthly, planFee: 1500, duration: 30, startOffset: -4, paidAmount: 1500, payMethod: 'UPI', payStatus: 'paid', ref: 'UPI9988221004' },
      { name: 'Deepak Yadav', phone: '9717889900', email: 'deepak.yadav@gmail.com', address: 'Sector 75, Noida', emergency: '9717800112', joinOffset: -140, status: 'inactive', planId: planMonthly, planFee: 1500, duration: 30, startOffset: -140, paidAmount: 1500, payMethod: 'Cash', payStatus: 'refunded', notes: 'Relocated out of city' },
    ];

    const insertMember = db.prepare(
      `INSERT INTO members (name, phone, email, address, emergency_contact, join_date, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertMembership = db.prepare(
      `INSERT INTO memberships (member_id, plan_id, start_date, end_date, fee_amount, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertPayment = db.prepare(
      `INSERT INTO payments (member_id, membership_id, amount, method, reference_number, notes, paid_at, paid_date, status, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const activeMemberIds: number[] = [];

    memberSeeds.forEach((m, idx) => {
      const joinDate = addDaysToDateStr(today, m.joinOffset);
      const startDate = addDaysToDateStr(today, m.startOffset);
      const endDate = addDaysToDateStr(startDate, m.duration);
      const createdAt = makeTs(joinDate, '10:15:00');

      const memberId = Number(
        insertMember.run(m.name, m.phone, m.email, m.address, m.emergency, joinDate, m.status, createdAt).lastInsertRowid
      );

      if (m.status === 'active') {
        activeMemberIds.push(memberId);
      }

      const membershipId = Number(
        insertMembership.run(memberId, m.planId, startDate, endDate, m.planFee, makeTs(startDate, '10:30:00')).lastInsertRowid
      );

      const payDate = m.startOffset > -20 ? startDate : addDaysToDateStr(today, idx % 2 === 0 ? -Math.min(Math.abs(m.startOffset), 18) : m.startOffset);
      insertPayment.run(
        memberId,
        membershipId,
        m.paidAmount,
        m.payMethod,
        m.ref ?? null,
        m.notes ?? null,
        makeTs(payDate, '11:00:00'),
        payDate,
        m.payStatus,
        idx % 3 === 0 ? adminId : staffId
      );
    });

    // Seed Attendance across today and previous 6 days (no duplicates per member per day)
    const insertAttendance = db.prepare(
      `INSERT OR IGNORE INTO attendance (member_id, checkin_at, checkin_date, recorded_by)
       VALUES (?, ?, ?, ?)`
    );

    const times = ['06:20:00', '06:45:00', '07:10:00', '07:35:00', '08:05:00', '09:15:00', '17:30:00', '18:10:00', '18:45:00', '19:20:00'];

    // Today's check-ins (8 active members)
    activeMemberIds.slice(0, 8).forEach((memberId, i) => {
      insertAttendance.run(memberId, makeTs(today, times[i % times.length]), today, i % 2 === 0 ? staffId : adminId);
    });

    // Historical check-ins for past 6 days
    for (let dayOffset = 1; dayOffset <= 6; dayOffset++) {
      const dateStr = addDaysToDateStr(today, -dayOffset);
      const count = 5 + ((dayOffset * 3) % 5);
      for (let j = 0; j < count; j++) {
        const memberId = activeMemberIds[(j + dayOffset) % activeMemberIds.length];
        insertAttendance.run(memberId, makeTs(dateStr, times[(j + dayOffset) % times.length]), dateStr, staffId);
      }
    }

    // Seed initial audit logs
    logAudit(db, {
      userId: adminId,
      action: 'SYSTEM_INIT',
      entityType: 'System',
      entityId: null,
      details: 'Initialized Shivanshu Fitness database with default plans and accounts.',
    });
    logAudit(db, {
      userId: adminId,
      action: 'PLAN_CREATE',
      entityType: 'Plan',
      entityId: planAnnual,
      details: 'Created Annual plan (365 days, ₹12,500).',
    });
    logAudit(db, {
      userId: staffId,
      action: 'PAYMENT_RECORD',
      entityType: 'Payment',
      entityId: 12,
      details: 'Recorded ₹12,500 Bank Transfer payment for Meera Reddy (Annual).',
    });
    logAudit(db, {
      userId: adminId,
      action: 'MEMBER_DEACTIVATE',
      entityType: 'Member',
      entityId: 14,
      details: 'Deactivated member Deepak Yadav (relocated out of city).',
    });
  });

  seed();
}
