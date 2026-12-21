import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDateShort, formatINR, formatPhone, getBrowserISTDateStr } from '../lib/format';
import type { AuthUser, DueItem, MemberListItem, PaymentRecord } from '../types';
import { EmptyState, ErrorNotice, Modal, SkeletonRows, StatusText } from './ui';

interface MemberMembershipOption {
  id: number;
  start_date: string;
  end_date: string;
  fee_amount: number;
  plan_name: string;
  paid_amount: number;
  due_amount: number;
}

export function PaymentsView({
  currentUser,
  onOpenMember,
  onToast,
}: {
  currentUser: AuthUser;
  onOpenMember: (id: number) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const isAdmin = currentUser.role === 'admin';
  const [tab, setTab] = useState<'ledger' | 'dues'>('ledger');
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [duesList, setDuesList] = useState<DueItem[]>([]);
  const [summary, setSummary] = useState({
    count: 0,
    collectedTotal: 0,
    refundedTotal: 0,
    pendingEntryTotal: 0,
    totalOutstandingDues: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Record payment modal
  const [createOpen, setCreateOpen] = useState(false);
  const [allMembers, setAllMembers] = useState<MemberListItem[]>([]);
  const [memberId, setMemberId] = useState('');
  const [memberMemberships, setMemberMemberships] = useState<MemberMembershipOption[]>([]);
  const [membershipId, setMembershipId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('UPI');
  const [status, setStatus] = useState<'paid' | 'partial' | 'pending'>('paid');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [paidDate, setPaidDate] = useState(getBrowserISTDateStr());
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Admin Edit / Reversal modal
  const [editPayment, setEditPayment] = useState<PaymentRecord | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editMethod, setEditMethod] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('UPI');
  const [editStatus, setEditStatus] = useState<'paid' | 'partial' | 'pending' | 'refunded'>('paid');
  const [editRef, setEditRef] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (methodFilter) qs.set('method', methodFilter);
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiFetch<{
        payments: PaymentRecord[];
        duesList: DueItem[];
        summary: typeof summary;
      }>(`/api/payments?${qs.toString()}`);
      setPayments(res.payments);
      setDuesList(res.duesList);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payments.');
    } finally {
      setLoading(false);
    }
  }, [search, methodFilter, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(loadPayments, 150);
    return () => window.clearTimeout(t);
  }, [loadPayments]);

  const loadMemberMemberships = useCallback(async (selectedMId: string, presetMsId?: number) => {
    if (!selectedMId) {
      setMemberMemberships([]);
      setMembershipId('');
      return;
    }
    try {
      const res = await apiFetch<{ memberships: MemberMembershipOption[] }>(
        `/api/payments/member-memberships/${selectedMId}`
      );
      setMemberMemberships(res.memberships);
      if (presetMsId) {
        const found = res.memberships.find((m) => m.id === presetMsId);
        setMembershipId(String(presetMsId));
        if (found && found.due_amount > 0) setAmount(String(found.due_amount));
      } else {
        const firstDue = res.memberships.find((m) => m.due_amount > 0) || res.memberships[0];
        setMembershipId(firstDue ? String(firstDue.id) : '');
        if (firstDue && firstDue.due_amount > 0) setAmount(String(firstDue.due_amount));
      }
    } catch {
      setMemberMemberships([]);
    }
  }, []);

  async function openCreateModal(preset?: DueItem) {
    setFormError(null);
    setMethod('UPI');
    setStatus('paid');
    setReference('');
    setNotes('');
    setPaidDate(getBrowserISTDateStr());
    setAmount(preset ? String(preset.due_amount) : '');
    setMemberId(preset ? String(preset.member_id) : '');
    setMembershipId(preset ? String(preset.membership_id) : '');
    setCreateOpen(true);

    try {
      const res = await apiFetch<{ members: MemberListItem[] }>('/api/members');
      setAllMembers(res.members);
    } catch {
      setAllMembers([]);
    }

    if (preset) {
      await loadMemberMemberships(String(preset.member_id), preset.membership_id);
    } else {
      setMemberMemberships([]);
    }
  }

  async function handleCreatePayment(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!memberId) {
      setFormError('Please select a member.');
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Amount must be greater than ₹0.');
      return;
    }

    setBusy(true);
    try {
      await apiFetch('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          member_id: Number(memberId),
          membership_id: membershipId ? Number(membershipId) : null,
          amount: amt,
          method,
          status,
          reference_number: reference.trim(),
          notes: notes.trim(),
          paid_date: paidDate,
        }),
      });
      setCreateOpen(false);
      onToast('success', `Recorded ${formatINR(amt)} payment.`);
      loadPayments();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save payment.');
    } finally {
      setBusy(false);
    }
  }

  function openEditModal(p: PaymentRecord) {
    setEditPayment(p);
    setEditAmount(String(p.amount));
    setEditMethod(p.method);
    setEditStatus(p.status);
    setEditRef(p.reference_number || '');
    setEditNotes(p.notes || '');
    setEditReason('');
    setEditError(null);
  }

  async function handleEditPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!editPayment) return;
    setEditError(null);
    const amt = Number(editAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setEditError('Amount must be greater than ₹0.');
      return;
    }
    if (editReason.trim().length < 3) {
      setEditError('Please enter a brief audit reason (minimum 3 characters).');
      return;
    }

    setBusy(true);
    try {
      await apiFetch(`/api/payments/${editPayment.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          amount: amt,
          method: editMethod,
          status: editStatus,
          reference_number: editRef.trim(),
          notes: editNotes.trim(),
          reason: editReason.trim(),
        }),
      });
      setEditPayment(null);
      onToast('success', 'Payment updated and recorded in audit log.');
      loadPayments();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update payment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-panel-enter">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Collected (Filtered)</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatINR(summary.collectedTotal)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Outstanding Dues</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {formatINR(summary.totalOutstandingDues)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Refunded / Reversed</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-700 tabular-nums">
            {formatINR(summary.refundedTotal)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Entries Showing</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.count}
          </p>
        </div>
      </div>

      {/* Tabs & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit">
          <button
            type="button"
            onClick={() => setTab('ledger')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'ledger' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Payment History
          </button>
          <button
            type="button"
            onClick={() => setTab('dues')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'dues' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pending Dues ({duesList.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Record Payment
        </button>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadPayments} />}

      {tab === 'ledger' ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search member, phone, or ref…"
                className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            >
              <option value="">All methods</option>
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
              <option value="Card">Card</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            >
              <option value="">All statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="pending">Pending</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3 text-left">Receipt / Date</th>
                    <th className="px-4 py-3 text-left">Member</th>
                    <th className="px-4 py-3 text-left">Plan</th>
                    <th className="px-4 py-3 text-left">Method / Ref</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    {isAdmin && <th className="px-6 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && payments.length === 0 ? (
                    <SkeletonRows rows={6} cols={isAdmin ? 7 : 6} />
                  ) : payments.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 7 : 6}>
                        <EmptyState
                          title="No payments found"
                          description="Record a payment or clear your filters to view the ledger."
                        />
                      </td>
                    </tr>
                  ) : (
                    payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                        <td className="px-6 py-3 whitespace-nowrap">
                          <p className="font-mono text-xs font-semibold text-slate-800 tabular-nums">#{p.id}</p>
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums">{formatDateShort(p.paid_date)}</p>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onOpenMember(p.member_id)}
                            className="font-medium text-slate-900 hover:text-blue-600 text-left"
                          >
                            {p.member_name}
                          </button>
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums">{formatPhone(p.member_phone)}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{p.plan_name ?? 'General'}</td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          <p>{p.method}</p>
                          {p.reference_number && <p className="font-mono text-[11px] text-slate-400">{p.reference_number}</p>}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatINR(p.amount)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusText status={p.status} />
                        </td>
                        {isAdmin && (
                          <td className="px-6 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                            >
                              <Edit2 className="h-3.5 w-3.5" /> Edit / Reverse
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 text-left">Member</th>
                  <th className="px-4 py-3 text-left">Plan</th>
                  <th className="px-4 py-3 text-left">Validity End</th>
                  <th className="px-4 py-3 text-right">Fee</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {duesList.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState
                        title="No pending dues"
                        description="Every assigned membership fee is paid in full."
                      />
                    </td>
                  </tr>
                ) : (
                  duesList.map((d) => (
                    <tr key={d.membership_id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-6 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenMember(d.member_id)}
                          className="font-medium text-slate-900 hover:text-blue-600 text-left"
                        >
                          {d.member_name}
                        </button>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">{formatPhone(d.member_phone)}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{d.plan_name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        {formatDateShort(d.end_date)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {formatINR(d.fee_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums">
                        {formatINR(d.paid_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-semibold text-amber-700 tabular-nums">
                        {formatINR(d.due_amount)}
                      </td>
                      <td className="px-6 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openCreateModal(d)}
                          className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                        >
                          Collect Due
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal
        open={createOpen}
        title="Record Payment"
        subtitle="Amount must be greater than ₹0. Linked dues recalculate automatically."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreatePayment} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">Member *</label>
            <select
              value={memberId}
              onChange={(e) => {
                setMemberId(e.target.value);
                loadMemberMemberships(e.target.value);
              }}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            >
              <option value="">Select member…</option>
              {allMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({formatPhone(m.phone)}){m.status === 'inactive' ? ' [Inactive]' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Membership (optional)</label>
            <select
              value={membershipId}
              onChange={(e) => {
                setMembershipId(e.target.value);
                const found = memberMemberships.find((ms) => String(ms.id) === e.target.value);
                if (found && found.due_amount > 0) setAmount(String(found.due_amount));
              }}
              disabled={!memberId}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60 focus:border-blue-600 focus:outline-none"
            >
              <option value="">General payment</option>
              {memberMemberships.map((ms) => (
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
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="1500"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Payment Date (IST)</label>
              <input
                type="date"
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Method *</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as typeof method)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="UPI">UPI</option>
                <option value="Cash">Cash</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="pending">Pending</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Reference Number (optional)</label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="UPI transaction ID / UTR / receipt ref"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Remarks"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60">
              {busy ? 'Saving…' : 'Save Payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Admin Edit / Reverse Payment Modal */}
      <Modal
        open={Boolean(editPayment)}
        title={`Edit / Reverse Receipt #${editPayment?.id ?? ''}`}
        subtitle={editPayment ? `${editPayment.member_name} · Logged permanently in Audit Log.` : ''}
        onClose={() => setEditPayment(null)}
      >
        <form onSubmit={handleEditPayment} className="space-y-4">
          {editError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{editError}</div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Amount (₹) *</label>
              <input
                type="number"
                min="1"
                step="1"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Method *</label>
              <select
                value={editMethod}
                onChange={(e) => setEditMethod(e.target.value as typeof editMethod)}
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
              <label className="block text-xs font-medium text-slate-700">Status *</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as typeof editStatus)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="pending">Pending</option>
                <option value="refunded">Refunded (Reversed)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reference #</label>
              <input
                type="text"
                value={editRef}
                onChange={(e) => setEditRef(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notes</label>
            <input
              type="text"
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Audit Reason (required) *</label>
            <input
              type="text"
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="e.g. Duplicate UPI entry reversed"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setEditPayment(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-60 ${
                editStatus === 'refunded' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              {busy ? 'Saving…' : editStatus === 'refunded' ? 'Confirm Reversal' : 'Save Update'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
