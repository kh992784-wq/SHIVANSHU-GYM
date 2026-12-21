import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  CreditCard,
  Edit2,
  Plus,
  Search,
  UserCheck,
  UserX,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api';
import {
  addDaysClient,
  formatDateShort,
  formatDateTimeIST,
  formatINR,
  formatPhone,
  getBrowserISTDateStr,
} from '../lib/format';
import type {
  AuthUser,
  MemberListItem,
  MemberProfile,
  PlanItem,
} from '../types';
import {
  ConfirmDialog,
  EmptyState,
  ErrorNotice,
  Modal,
  SkeletonRows,
  StatusText,
} from './ui';

interface DuplicateWarningState {
  message: string;
  matches: Array<{ id: number; name: string; phone: string; status: string }>;
}

export function MembersView({
  currentUser,
  selectedMemberId,
  openAddOnMount,
  onSelectMember,
  onClearAddOnMount,
  onToast,
}: {
  currentUser: AuthUser;
  selectedMemberId: number | null;
  openAddOnMount: boolean;
  onSelectMember: (id: number | null) => void;
  onClearAddOnMount: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [members, setMembers] = useState<MemberListItem[]>([]);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Add / Edit Member modal
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<MemberProfile['member'] | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await apiFetch<{ members: MemberListItem[] }>(`/api/members?${qs.toString()}`);
      setMembers(res.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load members.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  const loadPlans = useCallback(async () => {
    try {
      const res = await apiFetch<{ plans: PlanItem[] }>('/api/plans?activeOnly=true');
      setPlans(res.plans);
    } catch {
      // handled in UI if missing
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadMembers();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadMembers]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  useEffect(() => {
    if (openAddOnMount) {
      setEditingMember(null);
      setMemberModalOpen(true);
      onClearAddOnMount();
    }
  }, [openAddOnMount, onClearAddOnMount]);

  if (selectedMemberId !== null) {
    return (
      <MemberProfileView
        memberId={selectedMemberId}
        currentUser={currentUser}
        activePlans={plans}
        onBack={() => {
          onSelectMember(null);
          loadMembers();
        }}
        onToast={onToast}
      />
    );
  }

  return (
    <div className="space-y-5 animate-panel-enter">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-3 max-w-2xl">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search members by name or phone…"
              className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 shrink-0">
            {(['all', 'active', 'inactive'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  statusFilter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingMember(null);
            setMemberModalOpen(true);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Member
        </button>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadMembers} />}

      {/* Members Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-6 py-3 text-left">Member</th>
                <th className="px-4 py-3 text-left">Phone</th>
                <th className="px-4 py-3 text-left">Plan / Expiry</th>
                <th className="px-4 py-3 text-left">Joined</th>
                <th className="px-4 py-3 text-right">Dues</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-6 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && members.length === 0 ? (
                <SkeletonRows rows={6} cols={7} />
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="No members found"
                      description={
                        search || statusFilter !== 'all'
                          ? 'Try adjusting your search query or status filter.'
                          : 'Register your first gym member to start tracking memberships and attendance.'
                      }
                      actionLabel={search || statusFilter !== 'all' ? undefined : 'Add First Member'}
                      onAction={
                        search || statusFilter !== 'all'
                          ? undefined
                          : () => {
                              setEditingMember(null);
                              setMemberModalOpen(true);
                            }
                      }
                    />
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-3">
                      <button
                        type="button"
                        onClick={() => onSelectMember(m.id)}
                        className="font-medium text-slate-900 hover:text-blue-600 text-left"
                      >
                        {m.name}
                      </button>
                      {m.checked_in_today && (
                        <span className="ml-2 text-[11px] text-emerald-700">· Checked in</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatPhone(m.phone)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {m.plan_name ? (
                        <div>
                          <span className="text-slate-800">{m.plan_name}</span>
                          {m.membership_end && (
                            <span className="ml-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                              · {formatDateShort(m.membership_end)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">No plan assigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateShort(m.join_date)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {m.total_due > 0 ? (
                        <span className="font-semibold text-amber-700">{formatINR(m.total_due)}</span>
                      ) : (
                        <span className="text-slate-400">₹0</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {m.status === 'inactive' ? (
                        <StatusText status="inactive" label="Inactive" />
                      ) : m.membership_status ? (
                        <StatusText status={m.membership_status} />
                      ) : (
                        <StatusText status="active" label="Active" />
                      )}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectMember(m.id)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                      >
                        View Profile
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {!loading && members.length > 0 && (
          <div className="border-t border-slate-100 bg-slate-50/70 px-6 py-2.5 text-xs text-slate-500 tabular-nums">
            Showing {members.length} {members.length === 1 ? 'member' : 'members'}
          </div>
        )}
      </div>

      <MemberFormModal
        open={memberModalOpen}
        editingMember={editingMember}
        activePlans={plans}
        onClose={() => setMemberModalOpen(false)}
        onSaved={(newId) => {
          setMemberModalOpen(false);
          onToast('success', editingMember ? 'Member details updated.' : 'Member registered successfully.');
          loadMembers();
          if (!editingMember && newId) {
            onSelectMember(newId);
          }
        }}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ADD / EDIT MEMBER MODAL (WITH DUPLICATE PHONE WARNING)
// ─────────────────────────────────────────────────────────────────────────────

function MemberFormModal({
  open,
  editingMember,
  activePlans,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingMember: MemberProfile['member'] | null;
  activePlans: PlanItem[];
  onClose: () => void;
  onSaved: (id?: number) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [joinDate, setJoinDate] = useState(getBrowserISTDateStr());
  const [initialPlanId, setInitialPlanId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<DuplicateWarningState | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDuplicateWarning(null);
    if (editingMember) {
      setName(editingMember.name);
      setPhone(editingMember.phone);
      setEmail(editingMember.email || '');
      setAddress(editingMember.address || '');
      setEmergencyContact(editingMember.emergency_contact || '');
      setJoinDate(editingMember.join_date);
      setInitialPlanId('');
    } else {
      setName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setEmergencyContact('');
      setJoinDate(getBrowserISTDateStr());
      setInitialPlanId('');
    }
  }, [open, editingMember]);

  async function submitMember(confirmDuplicate: boolean) {
    setError(null);
    if (name.trim().length < 2) {
      setError('Full name is required (at least 2 characters).');
      return;
    }
    if (!phone.trim()) {
      setError('A 10-digit Indian mobile number is required.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
        emergency_contact: emergencyContact.trim(),
        join_date: joinDate,
        confirmDuplicate,
        initial_plan_id: !editingMember && initialPlanId ? Number(initialPlanId) : null,
        initial_start_date: joinDate,
      };

      if (editingMember) {
        await apiFetch(`/api/members/${editingMember.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onSaved(editingMember.id);
      } else {
        const res = await apiFetch<{ id: number }>('/api/members', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onSaved(res.id);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data.warning === 'duplicate_phone') {
        setDuplicateWarning({
          message: err.message,
          matches: (err.data.existingMembers as DuplicateWarningState['matches']) || [],
        });
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not save member. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      title={editingMember ? 'Edit Member Details' : 'Register New Member'}
      subtitle={editingMember ? 'Changes are validated on the server and logged.' : 'Phone numbers are normalized to 10-digit Indian mobile format.'}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitMember(false);
        }}
        className="space-y-4"
        noValidate
      >
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        {duplicateWarning && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
              <div className="space-y-2">
                <p className="font-semibold">Duplicate phone number detected</p>
                <p className="text-xs leading-relaxed text-amber-800">{duplicateWarning.message}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => submitMember(true)}
                    className="rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800"
                  >
                    Save Anyway
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplicateWarning(null)}
                    className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                  >
                    Change Number
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Full Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aarav Sharma"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Mobile Number *</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setDuplicateWarning(null);
              }}
              placeholder="98765 43210"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Joining Date (IST) *</label>
            <input
              type="date"
              value={joinDate}
              onChange={(e) => setJoinDate(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Email (optional)</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Emergency Contact (optional)</label>
            <input
              type="tel"
              value={emergencyContact}
              onChange={(e) => setEmergencyContact(e.target.value)}
              placeholder="10-digit mobile"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Address (optional)</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Sector / locality, city"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          {!editingMember && (
            <div className="sm:col-span-2 pt-2 border-t border-slate-100">
              <label className="block text-xs font-medium text-slate-700">
                Assign Initial Plan (optional)
              </label>
              <select
                value={initialPlanId}
                onChange={(e) => setInitialPlanId(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="">Assign later</option>
                {activePlans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.duration_days} days ({formatINR(p.fee)})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {submitting ? 'Saving…' : editingMember ? 'Save Changes' : 'Register Member'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MEMBER PROFILE DETAIL VIEW
// ─────────────────────────────────────────────────────────────────────────────

function MemberProfileView({
  memberId,
  currentUser,
  activePlans,
  onBack,
  onToast,
}: {
  memberId: number;
  currentUser: AuthUser;
  activePlans: PlanItem[];
  onBack: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [confirmStatusOpen, setConfirmStatusOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Assign plan form state
  const [planId, setPlanId] = useState('');
  const [startDate, setStartDate] = useState(getBrowserISTDateStr());
  const [assignError, setAssignError] = useState<string | null>(null);

  // Payment form state
  const [payMembershipId, setPayMembershipId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('UPI');
  const [payStatus, setPayStatus] = useState<'paid' | 'partial' | 'pending'>('paid');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<MemberProfile>(`/api/members/${memberId}`);
      setProfile(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load member profile.');
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCheckIn() {
    setActionBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/attendance', {
        method: 'POST',
        body: JSON.stringify({ member_id: memberId }),
      });
      onToast('success', res.message);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Check-in failed.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleToggleStatus() {
    if (!profile) return;
    setActionBusy(true);
    const nextStatus = profile.member.status === 'active' ? 'inactive' : 'active';
    try {
      await apiFetch(`/api/members/${memberId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setConfirmStatusOpen(false);
      onToast(
        'success',
        nextStatus === 'inactive'
          ? `${profile.member.name} deactivated. History preserved.`
          : `${profile.member.name} reactivated.`
      );
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAssignPlan(e: React.FormEvent) {
    e.preventDefault();
    setAssignError(null);
    if (!planId) {
      setAssignError('Please select an active membership plan.');
      return;
    }
    setActionBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/memberships', {
        method: 'POST',
        body: JSON.stringify({
          member_id: memberId,
          plan_id: Number(planId),
          start_date: startDate,
        }),
      });
      setAssignOpen(false);
      onToast('success', res.message);
      load();
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Could not assign plan.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    setPayError(null);
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayError('Enter a payment amount greater than ₹0.');
      return;
    }
    setActionBusy(true);
    try {
      await apiFetch('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          member_id: memberId,
          membership_id: payMembershipId ? Number(payMembershipId) : null,
          amount: amt,
          method: payMethod,
          status: payStatus,
          reference_number: payRef.trim(),
          notes: payNotes.trim(),
        }),
      });
      setPaymentOpen(false);
      onToast('success', `Recorded ${formatINR(amt)} payment.`);
      load();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Could not record payment.');
    } finally {
      setActionBusy(false);
    }
  }

  if (loading && !profile) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-36 bg-slate-200 rounded animate-pulse" />
        <div className="h-44 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> Back to Members
        </button>
        <ErrorNotice message={error || 'Member not found.'} onRetry={load} />
      </div>
    );
  }

  const { member, memberships, attendance, payments, totalDue, checkedInToday } = profile;
  const currentMs = memberships[0] ?? null;
  const selectedPlanObj = activePlans.find((p) => String(p.id) === planId);

  return (
    <div className="space-y-6 animate-panel-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Members
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {member.status === 'active' && (
            <>
              <button
                type="button"
                disabled={checkedInToday || actionBusy}
                onClick={handleCheckIn}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                <CheckCircle2 className={`h-4 w-4 ${checkedInToday ? 'text-emerald-600' : 'text-slate-500'}`} />
                {checkedInToday ? 'Checked In Today' : 'Check In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlanId(activePlans[0] ? String(activePlans[0].id) : '');
                  setStartDate(getBrowserISTDateStr());
                  setAssignError(null);
                  setAssignOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 whitespace-nowrap"
              >
                <CalendarPlus className="h-4 w-4" />
                Assign Plan
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              const dueMs = memberships.find((ms) => ms.due_amount > 0) || memberships[0];
              setPayMembershipId(dueMs ? String(dueMs.id) : '');
              setPayAmount(dueMs && dueMs.due_amount > 0 ? String(dueMs.due_amount) : '');
              setPayMethod('UPI');
              setPayStatus('paid');
              setPayRef('');
              setPayNotes('');
              setPayError(null);
              setPaymentOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <CreditCard className="h-4 w-4" />
            Record Payment
          </button>
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Edit2 className="h-4 w-4" />
            Edit
          </button>
          <button
            type="button"
            onClick={() => setConfirmStatusOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium whitespace-nowrap ${
              member.status === 'active'
                ? 'border-red-200 bg-white text-red-600 hover:bg-red-50'
                : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
            }`}
          >
            {member.status === 'active' ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
            {member.status === 'active' ? 'Deactivate' : 'Reactivate'}
          </button>
        </div>
      </div>

      {/* Header Summary Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl font-semibold text-slate-900">{member.name}</h2>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <StatusText status={member.status} />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
              <span className="font-mono tabular-nums">{formatPhone(member.phone)}</span>
              {member.email && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>{member.email}</span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span>Joined {formatDateShort(member.join_date)}</span>
            </div>
            {(member.address || member.emergency_contact) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                {member.address && <span>Address: {member.address}</span>}
                {member.emergency_contact && (
                  <span>Emergency Contact: <span className="font-mono tabular-nums">{formatPhone(member.emergency_contact)}</span></span>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-6 md:text-right shrink-0 pt-4 md:pt-0 border-t md:border-t-0 border-slate-100">
            <div>
              <p className="text-xs text-slate-500">Current Plan</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {currentMs ? currentMs.plan_name : 'None'}
              </p>
              {currentMs && (
                <p className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                  Exp {formatDateShort(currentMs.end_date)}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-slate-500">Pending Dues</p>
              <p className={`mt-1 font-mono text-lg font-semibold tabular-nums ${totalDue > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {formatINR(totalDue)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Check-ins</p>
              <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {attendance.length}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Memberships History */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Membership History</h3>
        </div>
        {memberships.length === 0 ? (
          <p className="px-6 py-8 text-sm text-slate-500 text-center">No plans assigned yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-2.5 text-left">Plan</th>
                  <th className="px-4 py-2.5 text-left">Start</th>
                  <th className="px-4 py-2.5 text-left">End</th>
                  <th className="px-4 py-2.5 text-right">Fee</th>
                  <th className="px-4 py-2.5 text-right">Paid</th>
                  <th className="px-4 py-2.5 text-right">Due</th>
                  <th className="px-6 py-2.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {memberships.map((ms) => (
                  <tr key={ms.id}>
                    <td className="px-6 py-3 font-medium text-slate-900">{ms.plan_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">{formatDateShort(ms.start_date)}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">{formatDateShort(ms.end_date)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">{formatINR(ms.fee_amount)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums">{formatINR(ms.paid_amount)}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      <span className={ms.due_amount > 0 ? 'font-semibold text-amber-700' : 'text-slate-400'}>
                        {formatINR(ms.due_amount)}
                      </span>
                    </td>
                    <td className="px-6 py-3">
                      <StatusText status={ms.computed_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Attendance + Payments Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Payment History</h3>
          </div>
          {payments.length === 0 ? (
            <p className="px-6 py-8 text-sm text-slate-500 text-center">No payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-2.5 text-left">Date</th>
                    <th className="px-4 py-2.5 text-left">Method</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-6 py-2.5 text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-6 py-3">
                        <p className="font-mono text-xs text-slate-800 tabular-nums">{formatDateShort(p.paid_date)}</p>
                        {p.plan_name && <p className="text-[11px] text-slate-500">{p.plan_name}</p>}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {p.method}
                        {p.reference_number && <p className="font-mono text-[11px] text-slate-400">{p.reference_number}</p>}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {formatINR(p.amount)}
                      </td>
                      <td className="px-6 py-3">
                        <StatusText status={p.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Recent Check-ins (IST)</h3>
          </div>
          {attendance.length === 0 ? (
            <p className="px-6 py-8 text-sm text-slate-500 text-center">No check-ins recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {attendance.map((a) => (
                <div key={a.id} className="px-6 py-2.5 flex items-center justify-between text-sm">
                  <span className="font-mono text-xs text-slate-800 tabular-nums">
                    {formatDateTimeIST(a.checkin_at)}
                  </span>
                  <span className="text-xs text-slate-500">by {a.recorded_by_name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {currentUser.role === 'staff' && (
        <p className="text-xs text-slate-400">
          Note: Payment edits or reversals require an Administrator account.
        </p>
      )}

      {/* Edit Modal */}
      <MemberFormModal
        open={editOpen}
        editingMember={member}
        activePlans={activePlans}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          onToast('success', 'Member details updated.');
          load();
        }}
      />

      {/* Assign Plan Modal */}
      <Modal
        open={assignOpen}
        title="Assign Membership Plan"
        subtitle={`Assign an active plan to ${member.name}. End date is calculated automatically.`}
        onClose={() => setAssignOpen(false)}
      >
        <form onSubmit={handleAssignPlan} className="space-y-4">
          {assignError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{assignError}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">Active Plan *</label>
            <select
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            >
              <option value="">Select a plan…</option>
              {activePlans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.duration_days} days · {formatINR(p.fee)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Start Date *</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              required
            />
          </div>
          {selectedPlanObj && startDate && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm flex items-center justify-between">
              <div>
                <p className="text-xs text-slate-500">Calculated End Date</p>
                <p className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatDateShort(addDaysClient(startDate, selectedPlanObj.duration_days))}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Plan Fee</p>
                <p className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatINR(selectedPlanObj.fee)}
                </p>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setAssignOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={actionBusy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
              {actionBusy ? 'Assigning…' : 'Assign Plan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        open={paymentOpen}
        title="Record Payment"
        subtitle={`Collect payment for ${member.name}.`}
        onClose={() => setPaymentOpen(false)}
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {payError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{payError}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">Link to Membership</label>
            <select
              value={payMembershipId}
              onChange={(e) => {
                setPayMembershipId(e.target.value);
                const found = memberships.find((ms) => String(ms.id) === e.target.value);
                if (found && found.due_amount > 0) setPayAmount(String(found.due_amount));
              }}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            >
              <option value="">General payment (no specific plan)</option>
              {memberships.map((ms) => (
                <option key={ms.id} value={ms.id}>
                  {ms.plan_name} ({formatDateShort(ms.start_date)}) — Due {formatINR(ms.due_amount)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Amount (₹) *</label>
              <input
                type="number"
                min="1"
                step="1"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Method *</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="UPI">UPI</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Payment Status *</label>
              <select
                value={payStatus}
                onChange={(e) => setPayStatus(e.target.value as typeof payStatus)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="pending">Pending</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reference # (optional)</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UPI / UTR / receipt"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Notes (optional)</label>
            <input
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Optional remarks"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setPaymentOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={actionBusy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
              {actionBusy ? 'Saving…' : 'Save Payment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmStatusOpen}
        title={member.status === 'active' ? 'Deactivate Member' : 'Reactivate Member'}
        message={
          member.status === 'active'
            ? `Deactivating ${member.name} blocks future check-ins and plan assignments while preserving all payment and attendance history.`
            : `Reactivating ${member.name} allows check-ins and new membership assignments again.`
        }
        confirmLabel={member.status === 'active' ? 'Deactivate' : 'Reactivate'}
        destructive={member.status === 'active'}
        loading={actionBusy}
        onConfirm={handleToggleStatus}
        onCancel={() => setConfirmStatusOpen(false)}
      />
    </div>
  );
}
