import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatDateTimeIST, formatINR } from '../lib/format';
import type { AuthUser, ReportData } from '../types';
import { EmptyState, ErrorNotice, SkeletonRows } from './ui';

type ReportType = 'members' | 'attendance' | 'expiry' | 'payments';

export function ReportsView({
  currentUser,
  onToast,
}: {
  currentUser: AuthUser;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}) {
  const isAdmin = currentUser.role === 'admin';
  const [reportType, setReportType] = useState<ReportType>('members');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const tabs: Array<{ id: ReportType; label: string }> = [
    { id: 'members', label: 'Members' },
    { id: 'attendance', label: 'Attendance' },
    { id: 'expiry', label: 'Membership Expiry' },
    ...(isAdmin ? [{ id: 'payments' as ReportType, label: 'Payments & Revenue' }] : []),
  ];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const res = await apiFetch<ReportData>(`/api/reports/${reportType}?${qs.toString()}`);
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setLoading(false);
    }
  }, [reportType, fromDate, toDate, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleExportCsv() {
    setExporting(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      await downloadCsv(`/api/reports/${reportType}/export?${qs.toString()}`, `shivanshu_fitness_${reportType}.csv`);
      onToast('success', 'CSV report downloaded.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  }

  function renderSummaryCards(data: ReportData) {
    const entries = Object.entries(data.summary);
    const labelMap: Record<string, { label: string; isCurrency?: boolean }> = {
      totalRecords: { label: 'Total Members' },
      activeCount: { label: 'Active' },
      inactiveCount: { label: 'Inactive' },
      totalCheckins: { label: 'Total Check-ins' },
      uniqueMembers: { label: 'Unique Members' },
      uniqueDays: { label: 'Active Days' },
      avgPerDay: { label: 'Avg / Day' },
      totalMemberships: { label: 'Memberships' },
      dueCount: { label: 'Due ≤ 7 Days' },
      expiredCount: { label: 'Expired' },
      totalDue: { label: 'Total Balance Due', isCurrency: true },
      totalTransactions: { label: 'Transactions' },
      collectedAmount: { label: 'Collected Revenue', isCurrency: true },
      refundedAmount: { label: 'Refunded', isCurrency: true },
      pendingAmount: { label: 'Pending Entries', isCurrency: true },
    };

    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {entries.slice(0, 4).map(([key, val]) => {
          const meta = labelMap[key] || { label: key };
          return (
            <div key={key} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs print-surface">
              <p className="text-xs font-medium text-slate-500">{meta.label}</p>
              <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {meta.isCurrency ? formatINR(val) : val}
              </p>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-panel-enter">
      {/* Report Print Header */}
      <div className="hidden print-only border-b border-slate-300 pb-3 mb-4">
        <h1 className="text-xl font-bold text-slate-900">Shivanshu Fitness — {report?.title}</h1>
        <p className="text-xs text-slate-500">
          Generated {report ? formatDateTimeIST(report.generatedAtIST) : ''} IST
        </p>
      </div>

      {/* Tabs & Export Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setReportType(t.id);
                setStatusFilter('all');
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                reportType === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
          <button
            type="button"
            disabled={exporting || !report || report.rows.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs no-print">
        <div>
          <label className="block text-xs font-medium text-slate-600">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono focus:border-blue-600 focus:outline-none"
          />
        </div>

        {reportType !== 'attendance' && (
          <div>
            <label className="block text-xs font-medium text-slate-600">Status Filter</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-600 focus:outline-none"
            >
              <option value="all">All</option>
              {reportType === 'members' && (
                <>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </>
              )}
              {reportType === 'expiry' && (
                <>
                  <option value="active">Active</option>
                  <option value="due_for_renewal">Due for Renewal (≤ 7 days)</option>
                  <option value="expired">Expired</option>
                </>
              )}
              {reportType === 'payments' && (
                <>
                  <option value="paid">Paid</option>
                  <option value="partial">Partial</option>
                  <option value="pending">Pending</option>
                  <option value="refunded">Refunded</option>
                </>
              )}
            </select>
          </div>
        )}

        {(fromDate || toDate || statusFilter !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
              setStatusFilter('all');
            }}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Reset Filters
          </button>
        )}
      </div>

      {!isAdmin && (
        <p className="text-xs text-slate-500 no-print">
          Operational reports are shown for your role. Full financial payment and revenue reports require Administrator access.
        </p>
      )}

      {error && <ErrorNotice message={error} onRetry={load} />}

      {report && renderSummaryCards(report)}

      <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden print-surface">
        <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">{report?.title ?? 'Report'}</h2>
          {report && (
            <span className="text-xs text-slate-500 tabular-nums">{report.rows.length} rows</span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
              <tr>
                {(report?.columns ?? []).map((col) => (
                  <th key={col} className="px-4 py-2.5 text-left whitespace-nowrap">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && !report ? (
                <SkeletonRows rows={6} cols={6} />
              ) : !report || report.rows.length === 0 ? (
                <tr>
                  <td colSpan={report?.columns.length || 6}>
                    <EmptyState
                      title="No records match this report filter"
                      description="Adjust the date range or status filter to view matching rows."
                    />
                  </td>
                </tr>
              ) : (
                report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-4 py-2.5 text-xs text-slate-700 font-mono tabular-nums whitespace-nowrap">
                        {String(cell)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
