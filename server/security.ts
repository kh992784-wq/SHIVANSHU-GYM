import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { getISTTimestamp } from './time';

/**
 * Hash a plaintext password with random salt using scrypt.
 * Stored format: scrypt$<hex_salt>$<hex_hash>
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Constant-time password verification against a stored scrypt hash.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/**
 * Normalizes Indian mobile numbers to 10 digits.
 * Accepts formats like "+91 98765 43210", "09876543210", "98765-43210".
 * Returns null if invalid.
 */
export function normalizeIndianPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  let normalized = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    normalized = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    normalized = digits.slice(1);
  }
  if (!/^[6-9]\d{9}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

/**
 * Format 10-digit phone for display as "98765 43210"
 */
export function formatPhoneDisplay(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return phone;
}

/**
 * Neutralize spreadsheet formula injection and RFC-4180 quote CSV values.
 */
export function csvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function logAudit(
  db: Database.Database,
  params: {
    userId: number | null;
    action: string;
    entityType: string;
    entityId?: number | string | null;
    details: string;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    params.userId,
    params.action,
    params.entityType,
    params.entityId === undefined || params.entityId === null ? null : String(params.entityId),
    params.details,
    getISTTimestamp()
  );
}
