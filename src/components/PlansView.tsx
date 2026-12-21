import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus, Power } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatINR } from '../lib/format';
import type { AuthUser, PlanItem } from '../types';
import { ConfirmDialog, EmptyState, ErrorNotice, Modal, StatusText } from './ui';

export function PlansView({
  currentUser,
  onToast,
}: {
  currentUser: AuthUser;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const isAdmin = currentUser.role === 'admin';
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [name, setName] = useState('');
  const [durationDays, setDurationDays] = useState('30');
  const [fee, setFee] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<PlanItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ plans: PlanItem[] }>('/api/plans');
      setPlans(res.plans);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load membership plans.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openCreate() {
    setEditingPlan(null);
    setName('');
    setDurationDays('30');
    setFee('');
    setDescription('');
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(plan: PlanItem) {
    setEditingPlan(plan);
    setName(plan.name);
    setDurationDays(String(plan.duration_days));
    setFee(String(plan.fee));
    setDescription(plan.description || '');
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const dur = Number(durationDays);
    const feeVal = Number(fee);
    if (name.trim().length < 2) {
      setFormError('Plan name must be at least 2 characters.');
      return;
    }
    if (!Number.isInteger(dur) || dur < 1) {
      setFormError('Duration must be a positive whole number of days.');
      return;
    }
    if (!Number.isFinite(feeVal) || feeVal < 0) {
      setFormError('Fee cannot be negative.');
      return;
    }

    setBusy(true);
    try {
      if (editingPlan) {
        await apiFetch(`/api/plans/${editingPlan.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: name.trim(),
            duration_days: dur,
            fee: feeVal,
            description: description.trim(),
          }),
        });
        onToast('success', `Updated plan "${name.trim()}".`);
      } else {
        await apiFetch('/api/plans', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            duration_days: dur,
            fee: feeVal,
            description: description.trim(),
          }),
        });
        onToast('success', `Created plan "${name.trim()}".`);
      }
      setModalOpen(false);
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save plan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmToggle() {
    if (!toggleTarget) return;
    const nextStatus = toggleTarget.status === 'active' ? 'inactive' : 'active';
    setBusy(true);
    try {
      await apiFetch(`/api/plans/${toggleTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onToast(
        'success',
        nextStatus === 'inactive'
          ? `${toggleTarget.name} deactivated. It can no longer be newly assigned.`
          : `${toggleTarget.name} reactivated.`
      );
      setToggleTarget(null);
      load();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not update plan status.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 animate-panel-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {isAdmin
            ? 'Configure membership packages, validity durations, and INR fees. Deactivated plans remain in history.'
            : 'Read-only catalog · Only active plans can be assigned to members.'}
        </p>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Add Plan
          </button>
        )}
      </div>

      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading && plans.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-44 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EmptyState
            title="No membership plans configured"
            description="Create your first membership package such as Monthly, Quarterly, or Annual."
            actionLabel={isAdmin ? 'Create Plan' : undefined}
            onAction={isAdmin ? openCreate : undefined}
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {plans
              .filter((p) => p.status === 'active')
              .map((plan) => (
                <div
                  key={plan.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-slate-900">{plan.name}</h3>
                      <StatusText status={plan.status} />
                    </div>
                    <p className="mt-3 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                      {formatINR(plan.fee)}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {plan.duration_days} days validity
                    </p>
                    {plan.description && (
                      <p className="mt-3 text-xs leading-relaxed text-slate-600">{plan.description}</p>
                    )}
                  </div>

                  <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 tabular-nums">
                      {plan.active_memberships} active
                    </span>
                    {isAdmin && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(plan)}
                          className="text-xs font-medium text-blue-600 hover:text-blue-800 inline-flex items-center gap-1"
                        >
                          <Edit2 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setToggleTarget(plan)}
                          className="text-xs font-medium text-red-600 hover:text-red-800 inline-flex items-center gap-1"
                        >
                          <Power className="h-3.5 w-3.5" /> Deactivate
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
          </div>

          {/* Complete Plans Ledger Table (includes deactivated plans) */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-6 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">All Plans (Including Legacy)</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-2.5 text-left">Plan Name</th>
                    <th className="px-4 py-2.5 text-right">Duration</th>
                    <th className="px-4 py-2.5 text-right">Fee (INR)</th>
                    <th className="px-4 py-2.5 text-right">Active / Total</th>
                    <th className="px-4 py-2.5 text-left">Status</th>
                    {isAdmin && <th className="px-6 py-2.5 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plans.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-6 py-3">
                        <p className="font-medium text-slate-900">{p.name}</p>
                        {p.description && <p className="text-xs text-slate-500 truncate max-w-sm">{p.description}</p>}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {p.duration_days} days
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {formatINR(p.fee)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {p.active_memberships} / {p.total_assignments}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText status={p.status} />
                      </td>
                      {isAdmin && (
                        <td className="px-6 py-3 text-right whitespace-nowrap space-x-3">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setToggleTarget(p)}
                            className={`text-xs font-semibold ${
                              p.status === 'active'
                                ? 'text-red-600 hover:text-red-800'
                                : 'text-emerald-700 hover:text-emerald-900'
                            }`}
                          >
                            {p.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Create / Edit Plan Modal */}
      <Modal
        open={modalOpen}
        title={editingPlan ? 'Edit Membership Plan' : 'Create Membership Plan'}
        subtitle="Duration must be positive days and fee cannot be negative."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700">Plan Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Quarterly"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Duration (Days) *</label>
              <input
                type="number"
                min="1"
                step="1"
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Fee (₹ INR) *</label>
              <input
                type="number"
                min="0"
                step="1"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                placeholder="1500"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-600 focus:outline-none"
                required
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Description (optional)</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Included gym access and benefits"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? 'Saving…' : editingPlan ? 'Save Changes' : 'Create Plan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.status === 'active' ? 'Deactivate Plan' : 'Activate Plan'}
        message={
          toggleTarget?.status === 'active'
            ? `Deactivating "${toggleTarget.name}" prevents new assignments while keeping all existing membership records intact.`
            : `Activating "${toggleTarget?.name}" makes it available for new membership assignments.`
        }
        confirmLabel={toggleTarget?.status === 'active' ? 'Deactivate' : 'Activate'}
        destructive={toggleTarget?.status === 'active'}
        loading={busy}
        onConfirm={handleConfirmToggle}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
