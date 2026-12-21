import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db';
import { hashToken } from './security';

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: 'admin' | 'staff';
  is_active: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionTokenHash?: string;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const rawToken = header.slice('Bearer '.length).trim();
  if (!rawToken || rawToken.length < 20) {
    res.status(401).json({ error: 'Invalid session. Please sign in again.' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const db = getDb();

  // Purge expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());

  const row = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.role, u.is_active, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { expires_at: number }) | undefined;

  if (!row || row.expires_at <= Date.now() || row.is_active !== 1) {
    res.status(401).json({ error: 'Session expired or inactive. Please sign in again.' });
    return;
  }

  req.user = {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    role: row.role,
    is_active: row.is_active,
  };
  req.sessionTokenHash = tokenHash;
  next();
}

export function requireRole(...allowedRoles: Array<'admin' | 'staff'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: 'Access denied. You do not have permission to perform this action.',
      });
      return;
    }
    next();
  };
}
