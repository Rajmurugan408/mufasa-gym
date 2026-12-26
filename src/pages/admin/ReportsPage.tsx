import { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import type {
  AttendanceRecord,
  GymSettings,
  MemberDirectoryRow,
  Membership,
  Payment,
  Registration,
} from '../../types/gym.ts';
import { apiRequest } from '../../lib/api.ts';
import { formatDateIST, formatINR, getTodayIST } from '../../lib/gymLogic.ts';
import {
  exportFullWorkbook,
  exportMembersToCSV,
  exportMembersToExcel,
  generateTableReportPDF,
} from '../../lib/exports.ts';
import { inputClass, PageSkeleton } from '../../components/BrandUI.tsx';
import { useToast } from '../../context/ToastContext.tsx';

interface SnapshotPayload {
  members: MemberDirectoryRow[];
  registrations: Registration[];
  memberships: Membership[];
  payments: Payment[];
  attendance: AttendanceRecord[];
  settings: GymSettings;
}

export default function ReportsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<SnapshotPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState(getTodayIST());

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<SnapshotPayload>('/api/admin/reports/snapshot');
      setData(res);
    } catch {
      toast('error', 'Failed to load reports data');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading || !data) return <PageSkeleton rows={5} />;

  const inRange = (dateStr: string) => {
    const d = dateStr.slice(0, 10);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const filteredMembers = data.members.filter((m) => inRange(m.joiningDate));
  const activeMembers = data.members.filter(
    (m) => !m.isArchived && (m.membershipStatus === 'Active' || m.membershipStatus === 'Expiring Soon'),
  );
  const expiredMembers = data.members.filter((m) => !m.isArchived && m.membershipStatus === 'Expired');
  const pendingPayments = data.members.filter((m) => !m.isArchived && m.pendingBalance > 0);
  const filteredPayments = data.payments.filter((p) => inRange(p.paymentDate));
  const filteredAttendance = data.attendance.filter((a) => inRange(a.date));
  const filteredRegs = data.registrations.filter((r) => inRange(r.submittedAt));

  const cards = [
    {
      title: 'All Members Report',
      count: filteredMembers.length,
      csv: () => exportMembersToCSV(filteredMembers, 'MUFSA-All-Members.csv'),
      excel: () => exportMembersToExcel(filteredMembers, 'MUFSA-All-Members.xlsx'),
      pdf: () =>
        generateTableReportPDF(
          'All Members Report',
          ['Member ID', 'Name', 'Mobile', 'Plan', 'Expiry', 'Status'],
          filteredMembers.map((m) => [m.memberCode, m.fullName, m.mobileNumber, m.planName, formatDateIST(m.expiryDate), m.membershipStatus]),
          'MUFSA-All-Members.pdf',
          data.settings,
        ),
    },
    {
      title: 'Active Members Report',
      count: activeMembers.length,
      csv: () => exportMembersToCSV(activeMembers, 'MUFSA-Active-Members.csv'),
      excel: () => exportMembersToExcel(activeMembers, 'MUFSA-Active-Members.xlsx'),
      pdf: () =>
        generateTableReportPDF(
          'Active Members Report',
          ['Member ID', 'Name', 'Plan', 'Start', 'Expiry', 'Days Left'],
          activeMembers.map((m) => [m.memberCode, m.fullName, m.planName, formatDateIST(m.startDate), formatDateIST(m.expiryDate), m.remainingDays ?? '']),
          'MUFSA-Active-Members.pdf',
          data.settings,
        ),
    },
    {
      title: 'Expired Memberships',
      count: expiredMembers.length,
      csv: () => exportMembersToCSV(expiredMembers, 'MUFSA-Expired-Members.csv'),
      excel: () => exportMembersToExcel(expiredMembers, 'MUFSA-Expired-Members.xlsx'),
      pdf: () =>
        generateTableReportPDF(
          'Expired Memberships Report',
          ['Member ID', 'Name', 'Mobile', 'Plan', 'Expired On'],
          expiredMembers.map((m) => [m.memberCode, m.fullName, m.mobileNumber, m.planName, formatDateIST(m.expiryDate)]),
          'MUFSA-Expired-Members.pdf',
          data.settings,
        ),
    },
    {
      title: 'Pending Payments Report',
      count: pendingPayments.length,
      csv: () => exportMembersToCSV(pendingPayments, 'MUFSA-Pending-Payments.csv'),
      excel: () => exportMembersToExcel(pendingPayments, 'MUFSA-Pending-Payments.xlsx'),
      pdf: () =>
        generateTableReportPDF(
          'Pending Payments Report',
          ['Member ID', 'Name', 'Total Fees', 'Paid', 'Pending'],
          pendingPayments.map((m) => [m.memberCode, m.fullName, formatINR(m.totalFees), formatINR(m.amountPaid), formatINR(m.pendingBalance)]),
          'MUFSA-Pending-Payments.pdf',
          data.settings,
        ),
    },
    {
      title: 'Payment Revenue Report',
      count: filteredPayments.length,
      csv: () => exportFullWorkbook({ ...data, payments: filteredPayments }),
      excel: () => exportFullWorkbook({ ...data, payments: filteredPayments }),
      pdf: () =>
        generateTableReportPDF(
          'Payment Collection Report',
          ['Receipt #', 'Date', 'Member', 'Method', 'Amount'],
          filteredPayments.map((p) => [p.receiptNumber, formatDateIST(p.paymentDate), p.memberName, p.paymentMethod, formatINR(p.amount)]),
          'MUFSA-Payments.pdf',
          data.settings,
        ),
    },
    {
      title: 'Registrations & Attendance',
      count: filteredRegs.length + filteredAttendance.length,
      csv: () => exportFullWorkbook({ ...data, registrations: filteredRegs, attendance: filteredAttendance }),
      excel: () => exportFullWorkbook({ ...data, registrations: filteredRegs, attendance: filteredAttendance }),
      pdf: () =>
        generateTableReportPDF(
          'New Registrations Report',
          ['Reg ID', 'Name', 'Mobile', 'Plan', 'Status'],
          filteredRegs.map((r) => [r.registrationCode, r.fullName, r.mobileNumber, r.preferredPlanName, r.status]),
          'MUFSA-Registrations.pdf',
          data.settings,
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1">From Date</label>
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={`${inputClass} h-9 w-40`} />
          </div>
          <div>
            <label className="block text-xs text-[#A1A1AA] mb-1">To Date</label>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={`${inputClass} h-9 w-40`} />
          </div>
          {fromDate && (
            <button type="button" onClick={() => setFromDate('')} className="text-xs text-[#A78BFA] hover:text-white mt-5">
              All Time
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print h-10 px-4 rounded-lg bg-[#0D0D10] border border-white/12 text-xs text-zinc-200 hover:bg-white/5 inline-flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5 text-[#8B5CF6]" />
            Print
          </button>
          <button
            type="button"
            onClick={() => {
              exportFullWorkbook({
                members: data.members,
                registrations: filteredRegs,
                memberships: data.memberships,
                payments: filteredPayments,
                attendance: filteredAttendance,
              });
              toast('success', '7-Sheet Excel workbook exported');
            }}
            className="h-10 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-medium text-white inline-flex items-center gap-2"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Download 7-Sheet Workbook (.xlsx)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {cards.map((card) => (
          <div key={card.title} className="rounded-xl bg-[#151518] border border-white/[0.08] p-5 flex flex-col justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">{card.title}</h2>
              <p className="text-xs text-[#A1A1AA] mt-1 tabular-nums">{card.count} record(s)</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={card.excel}
                className="flex-1 h-9 rounded-lg bg-[#8B5CF6]/15 hover:bg-[#8B5CF6] text-[#C4B5FD] hover:text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Excel
              </button>
              <button
                type="button"
                onClick={card.csv}
                className="h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/10 hover:bg-white/5 text-xs text-zinc-200 inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={card.pdf}
                className="h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/10 hover:bg-white/5 text-xs text-zinc-200 inline-flex items-center gap-1"
              >
                <FileText className="w-3.5 h-3.5" />
                PDF
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
