import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, Power, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDateTimeIST } from '../lib/format';
import type { AuditLogItem, AuthUser, StaffUser } from '../types';
import { AccessDeniedView, ConfirmDialog, ErrorNotice, Modal, StatusText } from './ui';

export function SettingsView({
  currentUser,
  onGoHome,
  onSettingsUpdated,
  onToast,
}: {
  currentUser: AuthUser;
  onGoHome: () => void;
  onSettingsUpdated: (gymName: string, branchName: string) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<'users' | 'branch' | 'audit'>('users');
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [systemInfo, setSystemInfo] = useState<Record<string, string | number>>({});
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [auditSearch, setAuditSearch] = useState('');

  const [gymName, setGymName] = useState('Shivanshu Fitness');
  const [branchName, setBranchName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [address, setAddress] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create user modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'staff' | 'admin'>('staff');
  const [userError, setUserError] = useState<string | null>(null);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<StaffUser | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  // Toggle status confirm
  const [toggleTarget, setToggleTarget] = useState<StaffUser | null>(null);

  const loadSettings = useCallback(async () => {
    if (currentUser.role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        settings: Record<string, string>;
        systemInfo: Record<string, string | number>;
        users: StaffUser[];
      }>('/api/settings');
      setGymName(res.settings.gym_name || 'Shivanshu Fitness');
      setBranchName(res.settings.branch_name || '');
      setContactPhone(res.settings.contact_phone || '');
      setContactEmail(res.settings.contact_email || '');
      setAddress(res.settings.address || '');
      setSystemInfo(res.systemInfo);
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    } finally {
      setLoading(false);
    }
  }, [currentUser.role]);

  const loadAuditLogs = useCallback(async () => {
    if (currentUser.role !== 'admin') return;
    try {
      const qs = new URLSearchParams();
      if (auditSearch.trim()) qs.set('q', auditSearch.trim());
      const res = await apiFetch<{ logs: AuditLogItem[] }>(`/api/settings/audit-logs?${qs.toString()}`);
      setLogs(res.logs);
    } catch {
      // handled elsewhere
    }
  }, [currentUser.role, auditSearch]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (tab === 'audit') {
      const t = window.setTimeout(loadAuditLogs, 150);
      return () => window.clearTimeout(t);
    }
  }, [tab, loadAuditLogs]);

  if (currentUser.role !== 'admin') {
    return <AccessDeniedView section="Settings & Staff Management" onGoHome={onGoHome} />;
  }

  async function handleSaveBranch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          gym_name: gymName.trim(),
          branch_name: branchName.trim(),
          contact_phone: contactPhone.trim(),
          contact_email: contactEmail.trim(),
          address: address.trim(),
        }),
      });
      onSettingsUpdated(gymName.trim(), branchName.trim());
      onToast('success', 'Gym branch settings saved.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setUserError(null);
    if (newPassword.length < 8) {
      setUserError('Password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/settings/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername.trim(),
          full_name: newFullName.trim(),
          password: newPassword,
          role: newRole,
        }),
      });
      setCreateOpen(false);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setNewRole('staff');
      onToast('success', 'User account created.');
      loadSettings();
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Could not create user.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleUserStatus() {
    if (!toggleTarget) return;
    setBusy(true);
    const nextActive = toggleTarget.is_active === 1 ? 0 : 1;
    try {
      await apiFetch(`/api/settings/users/${toggleTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: Boolean(nextActive) }),
      });
      setToggleTarget(null);
      onToast('success', `${toggleTarget.username} ${nextActive ? 'activated' : 'deactivated'}.`);
      loadSettings();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to change account status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (resetPwd.length < 8) {
      setResetError('Password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/api/settings/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password: resetPwd }),
      });
      setResetTarget(null);
      setResetPwd('');
      onToast('success', `Password reset for ${resetTarget.username}.`);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-panel-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {(
            [
              { id: 'users', label: 'Staff & Users' },
              { id: 'branch', label: 'Gym Profile' },
              { id: 'audit', label: 'Audit Logs' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'users' && (
          <button
            type="button"
            onClick={() => {
              setUserError(null);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add User
          </button>
        )}
      </div>

      {error && <ErrorNotice message={error} onRetry={loadSettings} />}

      {tab === 'users' && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 text-left">Name</th>
                  <th className="px-4 py-3 text-left">Username</th>
                  <th className="px-4 py-3 text-left">Role</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-sm text-slate-500">Loading users…</td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-6 py-3 font-medium text-slate-900">
                        {u.full_name}
                        {u.id === currentUser.id && (
                          <span className="ml-2 text-xs text-slate-400">(You)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{u.username}</td>
                      <td className="px-4 py-3 text-xs capitalize text-slate-700">{u.role}</td>
                      <td className="px-4 py-3">
                        <StatusText status={u.is_active === 1 ? 'active' : 'inactive'} />
                      </td>
                      <td className="px-6 py-3 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPwd('');
                            setResetError(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Reset Password
                        </button>
                        {u.id !== currentUser.id && (
                          <button
                            type="button"
                            onClick={() => setToggleTarget(u)}
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${
                              u.is_active === 1
                                ? 'text-red-600 hover:text-red-800'
                                : 'text-emerald-700 hover:text-emerald-900'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                            {u.is_active === 1 ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'branch' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleSaveBranch} className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Branch Details</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700">Gym Brand Name</label>
              <input
                type="text"
                value={gymName}
                onChange={(e) => setGymName(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Branch Name</label>
              <input
                type="text"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Contact Phone</label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Contact Email</label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="pt-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {busy ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 shadow-xs h-fit space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Operational Rules</h2>
            <dl className="divide-y divide-slate-100 text-sm">
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Currency</dt>
                <dd className="font-mono text-slate-900">{String(systemInfo.currency || 'INR (₹)')}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Timezone</dt>
                <dd className="font-mono text-slate-900">{String(systemInfo.timezone || 'Asia/Kolkata (IST)')}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Renewal Warning Window</dt>
                <dd className="font-mono text-slate-900">{String(systemInfo.renewalWindowDays || 7)} days</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Check-in Rule</dt>
                <dd className="text-slate-900 text-right">1 per member / IST day</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Storage</dt>
                <dd className="text-slate-900 text-right">{String(systemInfo.databaseEngine || 'SQLite')}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search audit logs…"
              className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3 text-left">Timestamp (IST)</th>
                    <th className="px-4 py-3 text-left">Actor</th>
                    <th className="px-4 py-3 text-left">Action</th>
                    <th className="px-4 py-3 text-left">Entity</th>
                    <th className="px-6 py-3 text-left">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-8 text-center text-sm text-slate-500">
                        No audit entries match your search.
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="px-6 py-2.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatDateTimeIST(log.created_at)}
                        </td>
                        <td className="px-4 py-2.5 text-xs font-medium text-slate-800 whitespace-nowrap">
                          {log.username}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-blue-700 whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                          {log.entity_type}{log.entity_id ? ` #${log.entity_id}` : ''}
                        </td>
                        <td className="px-6 py-2.5 text-xs text-slate-700">{log.details}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Create User Modal */}
      <Modal
        open={createOpen}
        title="Add Staff or Admin Account"
        subtitle="Passwords are hashed securely on the server with salted scrypt."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          {userError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{userError}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">Full Name *</label>
            <input
              type="text"
              value={newFullName}
              onChange={(e) => setNewFullName(e.target.value)}
              placeholder="e.g. Rohan Kapoor"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Username *</label>
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="rohan.desk"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Role *</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'staff' | 'admin')}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="staff">Staff</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Password (min 8 chars) *</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Strong password"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
              {busy ? 'Creating…' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        title={`Reset Password — ${resetTarget?.username ?? ''}`}
        subtitle="Existing active sessions for this user will be revoked."
        onClose={() => setResetTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          {resetError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{resetError}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">New Password (min 8 chars) *</label>
            <input
              type="password"
              value={resetPwd}
              onChange={(e) => setResetPwd(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setResetTarget(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
              {busy ? 'Updating…' : 'Update Password'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.is_active === 1 ? 'Deactivate Account' : 'Activate Account'}
        message={
          toggleTarget?.is_active === 1
            ? `Deactivating '${toggleTarget.username}' immediately revokes their active sessions and blocks future sign-ins.`
            : `Reactivating '${toggleTarget?.username}' allows them to sign in again.`
        }
        confirmLabel={toggleTarget?.is_active === 1 ? 'Deactivate' : 'Activate'}
        destructive={toggleTarget?.is_active === 1}
        loading={busy}
        onConfirm={handleToggleUserStatus}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
