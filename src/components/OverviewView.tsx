import React, { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, CheckSquare, CreditCard, UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDateShort, formatINR, formatPhone, formatTimeIST } from '../lib/format';
import type { DashboardData, NavSection } from '../types';
import { ErrorNotice, StatusText } from './ui';

export function OverviewView({
  onNavigate,
  onOpenMember,
  onQuickAddMember,
}: {
  onNavigate: (section: NavSection) => void;
  onOpenMember: (memberId: number) => void;
  onQuickAddMember: () => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-panel-enter">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-white p-5 h-28 animate-pulse">
              <div className="h-3 w-24 bg-slate-100 rounded" />
              <div className="mt-4 h-7 w-28 bg-slate-100 rounded" />
              <div className="mt-3 h-3 w-32 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white h-80 animate-pulse" />
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white h-80 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return <ErrorNotice message={error} onRetry={load} />;
  }

  if (!data) return null;

  const { kpis, growthSeries, recentActivity, upcomingRenewals } = data;
  const activePct =
    kpis.totalMembers > 0 ? Math.round((kpis.activeMemberships / kpis.totalMembers) * 100) : 0;

  return (
    <div className="space-y-6 animate-panel-enter">
      {/* Quick actions bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-500">
          Live database summary · <span className="tabular-nums font-medium text-slate-700">{kpis.dueForRenewalCount}</span> due for renewal within 7 days
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onQuickAddMember}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            Add Member
          </button>
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <CheckSquare className="h-4 w-4" />
            Check In
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <CreditCard className="h-4 w-4" />
            Record Payment
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500 tracking-wide">Total Members</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {kpis.totalMembers}
          </p>
          <p className="mt-1.5 text-xs text-emerald-700 font-medium tabular-nums">
            +{kpis.newMembersThisMonth} joined this month
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500 tracking-wide">Active Memberships</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {kpis.activeMemberships}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {activePct}% of members · {kpis.activePlansCount} active plans
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500 tracking-wide">Today’s Check-ins</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {kpis.todayCheckins}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            Recorded on {formatDateShort(data.todayIST)} (IST)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-medium text-slate-500 tracking-wide">Monthly Revenue</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-slate-900 tabular-nums">
            {formatINR(kpis.monthlyRevenue)}
          </p>
          <p className="mt-1.5 text-xs text-amber-700 font-medium tabular-nums">
            {formatINR(kpis.totalPendingDues)} total dues pending
          </p>
        </div>
      </div>

      {/* Membership Growth Chart + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-6 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Membership Growth</h2>
              <p className="text-xs text-slate-500 mt-0.5">Cumulative registered members over the last 6 months</p>
            </div>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              Current: {kpis.totalMembers}
            </span>
          </div>

          <div className="mt-6 h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={growthSeries} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                    boxShadow: '0 8px 20px -6px rgba(15, 23, 42, 0.12)',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown, name: unknown) => {
                    if (name === 'totalMembers') return [String(value), 'Total Members'];
                    if (name === 'newMembers') return [String(value), 'New Joins'];
                    return [String(value), String(name)];
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="totalMembers"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: '#1d4ed8', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Recent Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap"
            >
              View log
            </button>
          </div>

          <div className="mt-4 divide-y divide-slate-100 flex-1">
            {recentActivity.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No recent activity recorded yet.</p>
            ) : (
              recentActivity.map((item, idx) => (
                <button
                  key={`${item.type}-${item.member_id}-${idx}`}
                  type="button"
                  onClick={() => onOpenMember(item.member_id)}
                  className="w-full py-2.5 flex items-start justify-between gap-3 text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{item.title}</p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{item.subtitle}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatTimeIST(item.timestamp)}
                    </p>
                    <p className="text-[11px] text-slate-400 tabular-nums">
                      {formatDateShort(item.timestamp.slice(0, 10)).slice(0, 6)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Upcoming Renewals (7-day window) */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Due for Renewal</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Active memberships expiring within the next 7 days ({kpis.expiredMembershipsCount} currently expired)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap"
          >
            Expiry report
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {upcomingRenewals.length === 0 ? (
          <div className="px-6 py-8 text-sm text-slate-500 text-center">
            No active memberships are expiring within the next 7 days.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-2.5 text-left">Member</th>
                  <th className="px-4 py-2.5 text-left">Phone</th>
                  <th className="px-4 py-2.5 text-left">Plan</th>
                  <th className="px-4 py-2.5 text-left">Expiry Date</th>
                  <th className="px-4 py-2.5 text-right">Remaining</th>
                  <th className="px-6 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {upcomingRenewals.map((r) => (
                  <tr key={r.membership_id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-6 py-3 font-medium text-slate-900">{r.member_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                      {formatPhone(r.member_phone)}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{r.plan_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                      {formatDateShort(r.end_date)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <StatusText
                        status="due_for_renewal"
                        label={r.days_remaining === 0 ? 'Expires today' : `${r.days_remaining}d left`}
                      />
                    </td>
                    <td className="px-6 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenMember(r.member_id)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-800 whitespace-nowrap"
                      >
                        Renew / View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
