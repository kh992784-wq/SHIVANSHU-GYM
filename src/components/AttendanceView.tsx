import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDateShort, formatPhone, formatTimeIST, getBrowserISTDateStr } from '../lib/format';
import type { AttendanceRecord, MemberListItem } from '../types';
import { EmptyState, ErrorNotice, SkeletonRows } from './ui';

export function AttendanceView({
  onOpenMember,
  onToast,
}: {
  onOpenMember: (id: number) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const [dateFilter, setDateFilter] = useState(getBrowserISTDateStr());
  const [showAllDates, setShowAllDates] = useState(false);
  const [search, setSearch] = useState('');

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [todayTotal, setTodayTotal] = useState(0);
  const [dailySummary, setDailySummary] = useState<Array<{ checkin_date: string; count: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeMembers, setActiveMembers] = useState<MemberListItem[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [checkingIn, setCheckingIn] = useState(false);

  const loadAttendance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (!showAllDates && dateFilter) qs.set('date', dateFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await apiFetch<{
        todayTotal: number;
        records: AttendanceRecord[];
        dailySummary: Array<{ checkin_date: string; count: number }>;
      }>(`/api/attendance?${qs.toString()}`);
      setRecords(res.records);
      setTodayTotal(res.todayTotal);
      setDailySummary(res.dailySummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance.');
    } finally {
      setLoading(false);
    }
  }, [dateFilter, showAllDates, search]);

  const loadActiveMembers = useCallback(async () => {
    try {
      const res = await apiFetch<{ members: MemberListItem[] }>('/api/members?status=active');
      setActiveMembers(res.members);
    } catch {
      // handled elsewhere
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(loadAttendance, 150);
    return () => window.clearTimeout(t);
  }, [loadAttendance]);

  useEffect(() => {
    loadActiveMembers();
  }, [loadActiveMembers]);

  async function handleCheckIn(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedMemberId) {
      onToast('error', 'Select an active member to check in.');
      return;
    }
    setCheckingIn(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/attendance', {
        method: 'POST',
        body: JSON.stringify({ member_id: Number(selectedMemberId) }),
      });
      onToast('success', res.message);
      setSelectedMemberId('');
      await Promise.all([loadAttendance(), loadActiveMembers()]);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not record check-in.');
    } finally {
      setCheckingIn(false);
    }
  }

  return (
    <div className="space-y-5 animate-panel-enter">
      {/* Quick Check-In Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <form onSubmit={handleCheckIn} className="flex-1 flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 max-w-md">
              <label htmlFor="checkin-member" className="block text-xs font-medium text-slate-700">
                Record Daily Check-in (1 per member per IST day)
              </label>
              <select
                id="checkin-member"
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="">Choose an active member…</option>
                {activeMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({formatPhone(m.phone)}){m.checked_in_today ? ' — Already checked in today' : ''}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={checkingIn || !selectedMemberId}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <CheckSquare className="h-4 w-4" />
              {checkingIn ? 'Recording…' : 'Check In Now'}
            </button>
          </form>

          <div className="flex items-baseline gap-6 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-100 shrink-0">
            <div>
              <p className="text-xs text-slate-500">Today’s Total (IST)</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">{todayTotal}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Showing</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">{records.length}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search member name or phone…"
              className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3.5 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <input
            type="date"
            value={dateFilter}
            disabled={showAllDates}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setShowAllDates(false);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono disabled:opacity-50 focus:border-blue-600 focus:outline-none"
          />

          <button
            type="button"
            onClick={() => setShowAllDates((prev) => !prev)}
            className={`rounded-lg border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              showAllDates
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showAllDates ? 'Showing All Dates' : 'View All History'}
          </button>
        </div>
      </div>

      {error && <ErrorNotice message={error} onRetry={loadAttendance} />}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Attendance Table */}
        <div className="xl:col-span-9 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 text-left">Member</th>
                  <th className="px-4 py-3 text-left">Phone</th>
                  <th className="px-4 py-3 text-left">Date (IST)</th>
                  <th className="px-4 py-3 text-left">Time (IST)</th>
                  <th className="px-6 py-3 text-left">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && records.length === 0 ? (
                  <SkeletonRows rows={6} cols={5} />
                ) : records.length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState
                        title="No attendance entries found"
                        description="No check-ins match the selected date or search filter."
                      />
                    </td>
                  </tr>
                ) : (
                  records.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-6 py-3">
                        <button
                          type="button"
                          onClick={() => onOpenMember(r.member_id)}
                          className="font-medium text-slate-900 hover:text-blue-600 text-left"
                        >
                          {r.member_name}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                        {formatPhone(r.member_phone)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                        {formatDateShort(r.checkin_date)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 tabular-nums">
                        {formatTimeIST(r.checkin_at)}
                      </td>
                      <td className="px-6 py-3 text-xs text-slate-500">{r.recorded_by_name}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Last 7 Days Daily Summary */}
        <div className="xl:col-span-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs h-fit">
          <h3 className="text-sm font-semibold text-slate-900">Daily Totals (Last 7 Days)</h3>
          <div className="mt-3 divide-y divide-slate-100">
            {dailySummary.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">No entries yet.</p>
            ) : (
              dailySummary.map((d) => (
                <button
                  key={d.checkin_date}
                  type="button"
                  onClick={() => {
                    setDateFilter(d.checkin_date);
                    setShowAllDates(false);
                  }}
                  className="w-full py-2.5 flex items-center justify-between text-xs hover:bg-slate-50 -mx-2 px-2 rounded transition-colors"
                >
                  <span className="font-mono text-slate-600 tabular-nums">{formatDateShort(d.checkin_date)}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{d.count}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
