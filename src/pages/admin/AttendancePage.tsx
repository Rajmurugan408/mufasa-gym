import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Search, LogIn, LogOut, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import type { AttendanceRecord, MemberDirectoryRow } from '../../types/gym.ts';
import type { AdminOutletContext } from '../../components/AdminLayout.tsx';
import { apiRequest, ApiError } from '../../lib/api.ts';
import { formatDateIST, formatTimeIST, getTodayIST } from '../../lib/gymLogic.ts';
import { exportAttendanceToExcel } from '../../lib/exports.ts';
import { EmptyState, inputClass, MembershipStatusLabel, PageSkeleton } from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

export default function AttendancePage() {
  const { realtimeTick } = useOutletContext<AdminOutletContext>();
  const { toast } = useToast();

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [currentlyInside, setCurrentlyInside] = useState<AttendanceRecord[]>([]);
  const [members, setMembers] = useState<MemberDirectoryRow[]>([]);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState(getTodayIST());
  const [search, setSearch] = useState('');
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [loadingMembers, setLoadingMembers] = useState(true);

  const loadAttendance = useCallback(async () => {
    setLoadingRecords(true);
    setRecordsError(null);
    try {
      const attRes = await apiRequest<{
        records: AttendanceRecord[];
        currentlyInside: AttendanceRecord[];
        todayCount: number;
      }>(`/api/admin/attendance${dateFilter ? `?date=${encodeURIComponent(dateFilter)}` : ''}`);
      setRecords(attRes.records);
      setCurrentlyInside(attRes.currentlyInside);
    } catch (err) {
      setRecords([]);
      setCurrentlyInside([]);
      setRecordsError(err instanceof ApiError ? `${err.status} ${err.message}` : 'Failed to load attendance records');
    } finally {
      setLoadingRecords(false);
    }
  }, [dateFilter]);

  const loadMembers = useCallback(async () => {
    setLoadingMembers(true);
    try {
      const memRes = await apiRequest<{ members: MemberDirectoryRow[] }>('/api/admin/members');
      setMembers(memRes.members.filter((m) => !m.isArchived));
    } catch {
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  const load = useCallback(async () => {
    void Promise.all([loadAttendance(), loadMembers()]);
  }, [loadAttendance, loadMembers]);

  useEffect(() => {
    void load();
  }, [load, realtimeTick]);

  const matchingMembers = useMemo(() => {
    if (!search.trim()) return [];
    const q = search.trim().toLowerCase();
    return members
      .filter(
        (m) =>
          m.fullName.toLowerCase().includes(q) ||
          m.memberCode.toLowerCase().includes(q) ||
          m.mobileNumber.includes(q),
      )
      .slice(0, 6);
  }, [members, search]);

  const handleCheckIn = async (member: MemberDirectoryRow) => {
    try {
      await apiRequest('/api/admin/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ memberId: member.id }),
      });
      if (member.membershipStatus === 'Expired') {
        toast('info', `${member.fullName} checked in (Expired Warning)`, 'Membership needs renewal.');
      } else {
        toast('success', `${member.fullName} checked in`);
      }
      setSearch('');
      await load();
    } catch (err) {
      toast('error', 'Could not check in', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCheckOut = async (record: AttendanceRecord) => {
    try {
      await apiRequest(`/api/admin/attendance/${record.id}/check-out`, { method: 'POST' });
      toast('success', `${record.memberName} checked out`);
      await load();
    } catch (err) {
      toast('error', 'Could not check out', err instanceof Error ? err.message : undefined);
    }
  };

  if (loadingRecords || recordsError || !records) {
    return (
      <div className="space-y-4">
        <PageSkeleton rows={2} />
        {recordsError && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-rose-400">{recordsError}</p>
            <button
              type="button"
              onClick={loadAttendance}
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              Retry
            </button>
          </div>
        )}
        <PageSkeleton rows={4} />
      </div>
    );
  }

  const activeSet = new Set(currentlyInside.map((a) => a.memberId));

  return (
    <div className="space-y-6">
      {/* Quick Search & Check-In */}
      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Quick Check-In (Asia/Kolkata)</h2>
            <p className="text-xs text-[#A1A1AA]">
              Search by name, mobile number, or Member ID. Duplicate active check-ins are blocked automatically.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#A1A1AA]">Currently Inside:</span>
            <span className="font-mono font-semibold text-[#A78BFA] tabular-nums">{currentlyInside.length}</span>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type member name, mobile, or MFG ID..."
            className={`${inputClass} pl-9`}
          />
        </div>

        {matchingMembers.length > 0 && (
          <div className="divide-y divide-white/[0.06] rounded-lg bg-[#0D0D10] border border-white/10">
            {matchingMembers.map((m) => {
              const inside = activeSet.has(m.id);
              return (
                <div key={m.id} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">
                      {m.fullName} <span className="font-mono text-xs text-[#A78BFA] ml-1">{m.memberCode}</span>
                    </p>
                    <p className="text-xs text-[#A1A1AA] flex items-center gap-2 mt-0.5">
                      <span>{m.mobileNumber}</span>
                      <span>·</span>
                      <MembershipStatusLabel status={m.membershipStatus} />
                      {m.membershipStatus === 'Expired' && (
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <AlertTriangle className="w-3 h-3" /> Renewal overdue
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={inside}
                    onClick={() => handleCheckIn(m)}
                    className="h-9 px-3.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-40 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    {inside ? 'Inside Gym' : 'Check In'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Currently Inside */}
      {currentlyInside.length > 0 && (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5">
          <h3 className="font-display text-sm font-semibold text-white mb-3">
            Currently Inside Gym ({currentlyInside.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {currentlyInside.map((a) => (
              <div key={a.id} className="rounded-lg bg-[#0D0D10] border border-white/[0.08] p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{a.memberName}</p>
                  <p className="text-xs text-[#A1A1AA] font-mono tabular-nums">
                    {a.memberCode} · In {formatTimeIST(a.checkInTime)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCheckOut(a)}
                  className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <LogOut className="w-3 h-3" />
                  Out
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Attendance Log */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter attendance by date"
            className={`${inputClass} h-10 w-44`}
          />
          {dateFilter && (
            <button type="button" onClick={() => setDateFilter('')} className="text-xs text-[#A78BFA] hover:text-white">
              Show All Dates
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => exportAttendanceToExcel(records)}
          className="h-10 px-4 rounded-lg bg-[#151518] border border-white/12 text-xs text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#8B5CF6]" />
          Export Attendance Excel
        </button>
      </div>

      {records.length === 0 ? (
        <EmptyState
          title="No attendance records for this date"
          description="Use the Quick Check-In bar above to record member entry and exit times."
        />
      ) : (
        <div className="rounded-xl bg-[#151518] border border-white/[0.08] overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-white/[0.08] text-xs font-medium text-[#A1A1AA]">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Member ID</th>
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Check In</th>
                <th className="py-3 px-4">Check Out</th>
                <th className="py-3 px-4">Status at Entry</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {records.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-4 text-zinc-300 tabular-nums">{formatDateIST(a.date)}</td>
                  <td className="py-3 px-4 font-mono text-[#A78BFA] tabular-nums">{a.memberCode}</td>
                  <td className="py-3 px-4 text-white font-medium">{a.memberName}</td>
                  <td className="py-3 px-4 font-mono text-zinc-200 tabular-nums">{formatTimeIST(a.checkInTime)}</td>
                  <td className="py-3 px-4 font-mono text-[#A1A1AA] tabular-nums">
                    {a.checkOutTime ? formatTimeIST(a.checkOutTime) : 'Inside Gym'}
                  </td>
                  <td className="py-3 px-4"><MembershipStatusLabel status={a.membershipStatusAtCheckIn} /></td>
                  <td className="py-3 px-4 text-right">
                    {!a.checkOutTime && (
                      <button
                        type="button"
                        onClick={() => handleCheckOut(a)}
                        className="text-[#A78BFA] hover:text-white font-medium"
                      >
                        Check Out
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
