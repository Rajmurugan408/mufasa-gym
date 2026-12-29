import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  Search,
  ArrowUpDown,
  Download,
  Upload,
  Eye,
  Archive,
  RotateCcw,
  Columns,
  FileSpreadsheet,
  User,
} from 'lucide-react';
import type { MemberDirectoryRow, MembershipPlan } from '../../types/gym.ts';
import type { AdminOutletContext } from '../../components/AdminLayout.tsx';
import { apiRequest, ApiError } from '../../lib/api.ts';
import { formatDateIST, formatINR } from '../../lib/gymLogic.ts';
import {
  downloadMemberImportTemplate,
  exportMembersToCSV,
  exportMembersToExcel,
} from '../../lib/exports.ts';
import {
  EmptyState,
  inputClass,
  MembershipStatusLabel,
  PageSkeleton,
  PaymentStatusLabel,
  selectClass,
} from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

type SortKey =
  | 'memberCode'
  | 'fullName'
  | 'age'
  | 'joiningDate'
  | 'expiryDate'
  | 'remainingDays'
  | 'totalFees'
  | 'amountPaid'
  | 'pendingBalance';

const OPTIONAL_COLS = [
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'gender', label: 'Gender' },
  { key: 'age', label: 'Age' },
  { key: 'startDate', label: 'Start Date' },
  { key: 'totalFees', label: 'Total Fees' },
] as const;

type OptionalColKey = (typeof OPTIONAL_COLS)[number]['key'];

interface ImportPreviewRow {
  fullName: string;
  mobileNumber: string;
  dateOfBirth: string;
  gender: string;
  planName: string;
  joiningDate: string;
  amountPaid: number;
  batch: string;
}

export default function MembersPage() {
  const { realtimeTick } = useOutletContext<AdminOutletContext>();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [members, setMembers] = useState<MemberDirectoryRow[]>([]);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [planFilter, setPlanFilter] = useState('ALL');
  const [showArchived, setShowArchived] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('memberCode');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [showColsMenu, setShowColsMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState<Record<OptionalColKey, boolean>>({
    whatsapp: true,
    gender: true,
    age: true,
    startDate: true,
    totalFees: true,
  });

  const [importPreview, setImportPreview] = useState<ImportPreviewRow[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<MemberDirectoryRow | null>(null);

  const pageSize = 15;

  const loadMembersData = useCallback(async () => {
    setLoadingMembers(true);
    setMembersError(null);
    try {
      const mRes = await apiRequest<{ members: MemberDirectoryRow[] }>('/api/admin/member-directory', { cache: 'no-store' });
      if (!Array.isArray(mRes?.members)) throw new Error('Invalid member directory response');
      setMembers(mRes.members);
    } catch (err) {
      setMembers([]);
      setMembersError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load members database');
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  const loadPlans = useCallback(async () => {
    setLoadingPlans(true);
    try {
      const pRes = await apiRequest<{ plans: MembershipPlan[] }>('/api/admin/plans');
      setPlans(pRes.plans);
    } catch {
      setPlans([]);
    } finally {
      setLoadingPlans(false);
    }
  }, []);

  const load = useCallback(async () => {
    void Promise.all([loadMembersData(), loadPlans()]);
  }, [loadMembersData, loadPlans]);

  useEffect(() => {
    void load();
  }, [load, realtimeTick]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const filtered = useMemo(() => {
    const rows = members.filter((m) => {
      if (!showArchived && m.isArchived) return false;
      if (showArchived && !m.isArchived) return false;
      if (statusFilter !== 'ALL' && m.membershipStatus !== statusFilter) return false;
      if (paymentFilter !== 'ALL' && m.paymentStatus !== paymentFilter) return false;
      if (planFilter !== 'ALL' && m.planName !== planFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (
          !m.fullName.toLowerCase().includes(q) &&
          !m.memberCode.toLowerCase().includes(q) &&
          !m.mobileNumber.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    rows.sort((a, b) => {
      const av = a[sortKey] ?? '';
      const bv = b[sortKey] ?? '';
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
    return rows;
  }, [members, showArchived, statusFilter, paymentFilter, planFilter, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleArchiveConfirm = async () => {
    if (!archiveTarget) return;
    try {
      await apiRequest(`/api/admin/members/${archiveTarget.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({ isArchived: !archiveTarget.isArchived }),
      });
      toast(
        'success',
        archiveTarget.isArchived ? 'Member restored' : 'Member archived',
        archiveTarget.memberCode,
      );
      setArchiveTarget(null);
      await load();
    } catch {
      toast('error', 'Action failed');
    }
  };

  const handleExcelFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const wb = XLSX.read(reader.result, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
        const mapped: ImportPreviewRow[] = json.map((r) => ({
          fullName: String(r['Full Name'] || r['fullName'] || '').trim(),
          mobileNumber: String(r['Mobile Number'] || r['mobileNumber'] || r['Mobile'] || '').trim(),
          dateOfBirth: String(r['Date of Birth (YYYY-MM-DD)'] || r['dateOfBirth'] || '1995-01-01').trim(),
          gender: String(r['Gender'] || 'Male').trim(),
          planName: String(r['Plan Name'] || r['Plan'] || '').trim(),
          joiningDate: String(r['Joining Date (YYYY-MM-DD)'] || r['Joining Date'] || '').trim(),
          amountPaid: Number(r['Amount Paid'] || 0) || 0,
          batch: String(r['Batch'] || 'Morning').trim(),
        }));
        if (mapped.length === 0) {
          toast('error', 'No rows found in uploaded spreadsheet');
          return;
        }
        setImportPreview(mapped);
      } catch {
        toast('error', 'Could not read Excel file', 'Ensure it is a valid .xlsx or .csv file.');
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importing) return;
    setImporting(true);
    try {
      const res = await apiRequest<{ imported: number; skipped: string[] }>(
        '/api/admin/members/import',
        {
          method: 'POST',
          body: JSON.stringify({ rows: importPreview }),
        },
      );
      toast(
        'success',
        `Imported ${res.imported} member(s)`,
        res.skipped.length > 0 ? `${res.skipped.length} row(s) skipped.` : undefined,
      );
      setImportPreview(null);
      await load();
    } catch {
      toast('error', 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  if (loadingMembers) return <PageSkeleton rows={4} />;
  if (membersError || !members) {
    return (
      <div className="space-y-4">

        {membersError && (
          <div className="flex items-center justify-between gap-3">
            <p role="alert" className="text-sm text-rose-400">{membersError}</p>
            <button
              type="button"
              onClick={loadMembersData}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        )}
        <Link to="/admin/registrations" className="text-sm text-violet-300 underline">Check new registrations</Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!showArchived && members.length === 0 && (
        <Link to="/admin/registrations" className="block text-sm text-violet-300 underline">
          Review new registrations. Customers appear here after approval.
        </Link>
      )}
      {/* Spreadsheet Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, mobile, MFG ID"
              className={`${inputClass} pl-9 h-10 w-60`}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by membership status"
            className={`${selectClass} h-10 w-40`}
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Expiring Soon">Expiring Soon</option>
            <option value="Expired">Expired</option>
            <option value="Inactive">Inactive</option>
          </select>

          <select
            value={paymentFilter}
            onChange={(e) => {
              setPaymentFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by payment status"
            className={`${selectClass} h-10 w-36`}
          >
            <option value="ALL">All Payments</option>
            <option value="Paid">Paid</option>
            <option value="Partially Paid">Partially Paid</option>
            <option value="Unpaid">Unpaid</option>
          </select>

          <select
            value={planFilter}
            onChange={(e) => {
              setPlanFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by membership plan"
            className={`${selectClass} h-10 w-36`}
          >
            <option value="ALL">All Plans</option>
            {plans.map((p) => (
              <option key={p.id} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setShowArchived((v) => !v);
              setPage(1);
            }}
            className={`h-10 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              showArchived
                ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-white'
                : 'bg-[#151518] border-white/10 text-[#A1A1AA] hover:text-white'
            }`}
          >
            {showArchived ? 'Showing Archived' : 'View Archived'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          <button
            type="button"
            onClick={() => setShowColsMenu((v) => !v)}
            className="h-10 px-3 rounded-lg bg-[#151518] border border-white/10 text-xs text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5"
          >
            <Columns className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Columns
          </button>
          {showColsMenu && (
            <div className="absolute right-0 top-12 z-30 w-44 rounded-xl bg-[#1C1C21] border border-white/12 p-3 space-y-2 shadow-2xl">
              {OPTIONAL_COLS.map((c) => (
                <label key={c.key} className="flex items-center gap-2 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={visibleCols[c.key]}
                    onChange={(e) =>
                      setVisibleCols((prev) => ({ ...prev, [c.key]: e.target.checked }))
                    }
                    className="accent-[#8B5CF6]"
                  />
                  {c.label}
                </label>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => downloadMemberImportTemplate()}
            className="h-10 px-3 rounded-lg bg-[#151518] border border-white/10 text-xs text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            Template
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-10 px-3 rounded-lg bg-[#151518] border border-white/10 text-xs text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Import
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleExcelFileChange}
            className="sr-only"
          />

          <button
            type="button"
            onClick={() => exportMembersToCSV(filtered)}
            className="h-10 px-3 rounded-lg bg-[#151518] border border-white/10 text-xs text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#8B5CF6]" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => exportMembersToExcel(filtered)}
            className="h-10 px-3.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Spreadsheet Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          title={showArchived ? 'No archived members' : 'No members match your filters'}
          description={
            showArchived
              ? 'Archived members can be restored here at any time.'
              : 'Approve a pending registration or add a member manually to populate the spreadsheet database.'
          }
          action={
            !showArchived && (
              <Link
                to="/admin/add-member"
                className="inline-flex items-center h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-medium"
              >
                Add First Member
              </Link>
            )
          }
        />
      ) : (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-hidden">
          <div className="overflow-x-auto max-h-[62vh]">
            <table className="w-full text-left border-collapse min-w-[1150px] text-xs">
              <thead className="sticky top-0 z-10 bg-[#0D0D10] border-b border-white/12 text-[#A1A1AA] font-medium">
                <tr>
                  <th className="py-3 px-3">#</th>
                  <th className="py-3 px-3">
                    <button type="button" onClick={() => toggleSort('memberCode')} className="inline-flex items-center gap-1 hover:text-white">
                      Member ID <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">Photo</th>
                  <th className="py-3 px-3">
                    <button type="button" onClick={() => toggleSort('fullName')} className="inline-flex items-center gap-1 hover:text-white">
                      Full Name <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  {visibleCols.age && (
                    <th className="py-3 px-3">
                      <button type="button" onClick={() => toggleSort('age')} className="inline-flex items-center gap-1 hover:text-white">
                        Age <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                  )}
                  {visibleCols.gender && <th className="py-3 px-3">Gender</th>}
                  <th className="py-3 px-3">Mobile</th>
                  {visibleCols.whatsapp && <th className="py-3 px-3">WhatsApp</th>}
                  <th className="py-3 px-3">
                    <button type="button" onClick={() => toggleSort('joiningDate')} className="inline-flex items-center gap-1 hover:text-white">
                      Joining <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">Plan</th>
                  {visibleCols.startDate && <th className="py-3 px-3">Start</th>}
                  <th className="py-3 px-3">
                    <button type="button" onClick={() => toggleSort('expiryDate')} className="inline-flex items-center gap-1 hover:text-white">
                      Expiry <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right">
                    <button type="button" onClick={() => toggleSort('remainingDays')} className="inline-flex items-center gap-1 hover:text-white">
                      Days <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  {visibleCols.totalFees && (
                    <th className="py-3 px-3 text-right">
                      <button type="button" onClick={() => toggleSort('totalFees')} className="inline-flex items-center gap-1 hover:text-white">
                        Fees <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                  )}
                  <th className="py-3 px-3 text-right">
                    <button type="button" onClick={() => toggleSort('amountPaid')} className="inline-flex items-center gap-1 hover:text-white">
                      Paid <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 text-right">
                    <button type="button" onClick={() => toggleSort('pendingBalance')} className="inline-flex items-center gap-1 hover:text-white">
                      Balance <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3">Payment</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {paginated.map((m, idx) => (
                  <tr key={m.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 px-3 text-[#A1A1AA] tabular-nums">
                      {(page - 1) * pageSize + idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#A78BFA] tabular-nums whitespace-nowrap">
                      {m.memberCode}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="w-7 h-7 rounded-md bg-[#0D0D10] border border-white/10 overflow-hidden flex items-center justify-center">
                        {m.profilePhotoUrl ? (
                          <img src={m.profilePhotoUrl} alt={m.fullName} className="w-full h-full object-cover" />
                        ) : (
                          <User className="w-3.5 h-3.5 text-zinc-500" />
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-white whitespace-nowrap">
                      <Link to={`/admin/members/${m.id}`} className="hover:text-[#A78BFA]">
                        {m.fullName}
                      </Link>
                    </td>
                    {visibleCols.age && <td className="py-2.5 px-3 text-zinc-300 tabular-nums">{m.age}</td>}
                    {visibleCols.gender && <td className="py-2.5 px-3 text-[#A1A1AA]">{m.gender}</td>}
                    <td className="py-2.5 px-3 font-mono text-zinc-300 tabular-nums whitespace-nowrap">
                      {m.mobileNumber}
                    </td>
                    {visibleCols.whatsapp && (
                      <td className="py-2.5 px-3 font-mono text-[#A1A1AA] tabular-nums whitespace-nowrap">
                        {m.whatsappNumber}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-zinc-300 tabular-nums whitespace-nowrap">
                      {formatDateIST(m.joiningDate)}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-200 whitespace-nowrap">{m.planName}</td>
                    {visibleCols.startDate && (
                      <td className="py-2.5 px-3 text-[#A1A1AA] tabular-nums whitespace-nowrap">
                        {formatDateIST(m.startDate)}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-zinc-200 tabular-nums whitespace-nowrap">
                      {formatDateIST(m.expiryDate)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                        m.remainingDays === null
                          ? 'text-[#A1A1AA]'
                          : m.remainingDays < 0
                            ? 'text-rose-400'
                            : m.remainingDays <= 7
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                      }`}
                    >
                      {m.remainingDays ?? '—'}
                    </td>
                    {visibleCols.totalFees && (
                      <td className="py-2.5 px-3 text-right font-mono text-zinc-200 tabular-nums whitespace-nowrap">
                        {formatINR(m.totalFees)}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-400 tabular-nums whitespace-nowrap">
                      {formatINR(m.amountPaid)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-rose-400 tabular-nums whitespace-nowrap">
                      {formatINR(m.pendingBalance)}
                    </td>
                    <td className="py-2.5 px-3">
                      <PaymentStatusLabel status={m.paymentStatus} />
                    </td>
                    <td className="py-2.5 px-3">
                      <MembershipStatusLabel status={m.membershipStatus} />
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to={`/admin/members/${m.id}`}
                          aria-label={`View ${m.fullName}`}
                          className="p-1.5 rounded-md text-[#A1A1AA] hover:text-white hover:bg-white/10"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(m)}
                          aria-label={m.isArchived ? `Restore ${m.fullName}` : `Archive ${m.fullName}`}
                          className="p-1.5 rounded-md text-[#A1A1AA] hover:text-amber-400 hover:bg-white/10"
                        >
                          {m.isArchived ? (
                            <RotateCcw className="w-3.5 h-3.5" />
                          ) : (
                            <Archive className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-white/[0.08] flex items-center justify-between text-xs text-[#A1A1AA]">
            <span className="tabular-nums">
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filtered.length)} of{' '}
              {filtered.length} member(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
                className="h-8 px-3 rounded-md border border-white/10 disabled:opacity-40 hover:bg-white/5"
              >
                Prev
              </button>
              <span className="tabular-nums text-white">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="h-8 px-3 rounded-md border border-white/10 disabled:opacity-40 hover:bg-white/5"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive / Restore Confirmation Modal */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-white">
              {archiveTarget.isArchived ? 'Restore Member?' : 'Archive Member?'}
            </h2>
            <p className="text-sm text-[#A1A1AA]">
              {archiveTarget.fullName} ({archiveTarget.memberCode}) will be{' '}
              {archiveTarget.isArchived
                ? 'restored to the active member directory.'
                : 'moved to the archive without deleting payment or membership history.'}
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setArchiveTarget(null)}
                className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleArchiveConfirm}
                className="h-9 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Import Preview Modal */}
      {importPreview && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl rounded-2xl bg-[#151518] border border-white/12 p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <h2 className="font-display text-lg font-semibold text-white">
              Preview Excel Import ({importPreview.length} rows)
            </h2>
            <div className="overflow-x-auto rounded-lg border border-white/[0.08]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0D0D10] text-[#A1A1AA]">
                  <tr>
                    <th className="py-2 px-3">Full Name</th>
                    <th className="py-2 px-3">Mobile</th>
                    <th className="py-2 px-3">Plan</th>
                    <th className="py-2 px-3">Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {importPreview.slice(0, 12).map((row, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 text-white">{row.fullName}</td>
                      <td className="py-2 px-3 font-mono text-zinc-300">{row.mobileNumber}</td>
                      <td className="py-2 px-3 text-zinc-300">{row.planName || 'Default'}</td>
                      <td className="py-2 px-3 font-mono text-emerald-400">{formatINR(row.amountPaid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="h-9 px-4 rounded-lg border border-white/12 text-xs text-zinc-200 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importing}
                className="h-9 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white disabled:opacity-60"
              >
                {importing ? 'Importing...' : 'Import Valid Rows'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
