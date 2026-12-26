import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import type {
  AttendanceRecord,
  GymSettings,
  MemberDirectoryRow,
  Membership,
  Payment,
  Registration,
} from '../types/gym.ts';
import { formatDateIST, formatINR, formatTimeIST, sanitizeSpreadsheetCell } from './gymLogic.ts';

function sanitizeRow(obj: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = sanitizeSpreadsheetCell(v);
  }
  return out;
}

export function exportMembersToExcel(rows: MemberDirectoryRow[], filename = 'MUFSA-GYM-Members.xlsx') {
  const data = rows.map((m, idx) =>
    sanitizeRow({
      'S.No': idx + 1,
      'Member ID': m.memberCode,
      'Full Name': m.fullName,
      Age: m.age,
      Gender: m.gender,
      'Mobile Number': m.mobileNumber,
      'WhatsApp Number': m.whatsappNumber,
      Email: m.email,
      'Joining Date': m.joiningDate,
      'Membership Plan': m.planName,
      'Start Date': m.startDate,
      'Expiry Date': m.expiryDate,
      'Remaining Days': m.remainingDays ?? '',
      'Total Fees (INR)': m.totalFees,
      'Amount Paid (INR)': m.amountPaid,
      'Pending Balance (INR)': m.pendingBalance,
      'Payment Status': m.paymentStatus,
      'Membership Status': m.membershipStatus,
      'Fitness Goal': m.fitnessGoal,
      Batch: m.batch,
      'Assigned Trainer': m.assignedTrainer,
    }),
  );
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Members');
  XLSX.writeFile(wb, filename);
}

export function exportMembersToCSV(rows: MemberDirectoryRow[], filename = 'MUFSA-GYM-Members.csv') {
  const data = rows.map((m, idx) =>
    sanitizeRow({
      'S.No': idx + 1,
      'Member ID': m.memberCode,
      'Full Name': m.fullName,
      Age: m.age,
      Gender: m.gender,
      'Mobile Number': m.mobileNumber,
      'WhatsApp Number': m.whatsappNumber,
      'Joining Date': m.joiningDate,
      'Membership Plan': m.planName,
      'Start Date': m.startDate,
      'Expiry Date': m.expiryDate,
      'Remaining Days': m.remainingDays ?? '',
      'Total Fees': m.totalFees,
      'Amount Paid': m.amountPaid,
      'Pending Balance': m.pendingBalance,
      'Payment Status': m.paymentStatus,
      'Membership Status': m.membershipStatus,
    }),
  );
  const ws = XLSX.utils.json_to_sheet(data);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadMemberImportTemplate() {
  const sample = [
    {
      'Full Name': 'Rahul Verma',
      'Date of Birth (YYYY-MM-DD)': '1997-05-14',
      Gender: 'Male',
      'Mobile Number': '9876543210',
      'WhatsApp Number': '9876543210',
      Email: 'rahul@example.com',
      Address: 'Anamalai',
      'Emergency Contact Name': 'Suresh Verma',
      'Emergency Contact Number': '9876543211',
      'Height (cm)': 175,
      'Weight (kg)': 72,
      'Fitness Goal': 'Muscle Gain',
      Batch: 'Morning',
      'Joining Date (YYYY-MM-DD)': '2026-12-25',
      'Plan Name': '3 Months',
      'Amount Paid': 4000,
      'Payment Method': 'UPI',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template');
  XLSX.writeFile(wb, 'MUFSA-GYM-Import-Template.xlsx');
}

export function exportFullWorkbook(payload: {
  members: MemberDirectoryRow[];
  registrations: Registration[];
  memberships: Membership[];
  payments: Payment[];
  attendance: AttendanceRecord[];
}) {
  const wb = XLSX.utils.book_new();

  // Sheet 1 - Members
  const s1 = XLSX.utils.json_to_sheet(
    payload.members.map((m, i) =>
      sanitizeRow({
        'S.No': i + 1,
        'Member ID': m.memberCode,
        'Full Name': m.fullName,
        Age: m.age,
        Gender: m.gender,
        Mobile: m.mobileNumber,
        WhatsApp: m.whatsappNumber,
        'Joining Date': m.joiningDate,
        Plan: m.planName,
        'Start Date': m.startDate,
        'Expiry Date': m.expiryDate,
        'Remaining Days': m.remainingDays ?? '',
        'Total Fees': m.totalFees,
        'Amount Paid': m.amountPaid,
        'Pending Balance': m.pendingBalance,
        'Payment Status': m.paymentStatus,
        'Membership Status': m.membershipStatus,
      }),
    ),
  );
  XLSX.utils.book_append_sheet(wb, s1, 'Members');

  // Sheet 2 - Registrations
  const s2 = XLSX.utils.json_to_sheet(
    payload.registrations.map((r) =>
      sanitizeRow({
        'Registration ID': r.registrationCode,
        'Full Name': r.fullName,
        Mobile: r.mobileNumber,
        'Preferred Plan': r.preferredPlanName,
        Batch: r.batch,
        Goal: r.fitnessGoal,
        Status: r.status,
        'Submitted At': formatDateIST(r.submittedAt),
      }),
    ),
  );
  XLSX.utils.book_append_sheet(wb, s2, 'Registrations');

  // Sheet 3 - Memberships
  const s3 = XLSX.utils.json_to_sheet(
    payload.memberships.map((ms) =>
      sanitizeRow({
        'Member Ref': ms.memberId,
        Plan: ms.planName,
        'Duration (Months)': ms.durationMonths,
        'Start Date': ms.startDate,
        'Expiry Date': ms.expiryDate,
        'Base Price': ms.basePrice,
        Discount: ms.discount,
        'Final Amount': ms.finalAmount,
        Status: ms.status,
      }),
    ),
  );
  XLSX.utils.book_append_sheet(wb, s3, 'Memberships');

  // Sheet 4 - Payments
  const s4 = XLSX.utils.json_to_sheet(
    payload.payments.map((p) =>
      sanitizeRow({
        'Receipt #': p.receiptNumber,
        'Member ID': p.memberCode,
        'Member Name': p.memberName,
        Amount: p.amount,
        Method: p.paymentMethod,
        Reference: p.transactionRef,
        Date: p.paymentDate,
        Notes: p.notes,
      }),
    ),
  );
  XLSX.utils.book_append_sheet(wb, s4, 'Payments');

  // Sheet 5 - Attendance
  const s5 = XLSX.utils.json_to_sheet(
    payload.attendance.map((a) =>
      sanitizeRow({
        Date: a.date,
        'Member ID': a.memberCode,
        'Member Name': a.memberName,
        'Check In': formatTimeIST(a.checkInTime),
        'Check Out': a.checkOutTime ? formatTimeIST(a.checkOutTime) : 'Inside Gym',
        Status: a.membershipStatusAtCheckIn,
      }),
    ),
  );
  XLSX.utils.book_append_sheet(wb, s5, 'Attendance');

  // Sheet 6 - Pending Payments
  const pendingRows = payload.members.filter((m) => m.pendingBalance > 0 && !m.isArchived);
  const s6 = XLSX.utils.json_to_sheet(
    pendingRows.map((m) =>
      sanitizeRow({
        'Member ID': m.memberCode,
        'Full Name': m.fullName,
        Mobile: m.mobileNumber,
        Plan: m.planName,
        'Total Fees': m.totalFees,
        Paid: m.amountPaid,
        'Pending Balance': m.pendingBalance,
        Status: m.paymentStatus,
      }),
    ),
  );
  XLSX.utils.book_append_sheet(wb, s6, 'Pending Payments');

  // Sheet 7 - Expired Memberships
  const expiredRows = payload.members.filter((m) => m.membershipStatus === 'Expired');
  const s7 = XLSX.utils.json_to_sheet(
    expiredRows.map((m) =>
      sanitizeRow({
        'Member ID': m.memberCode,
        'Full Name': m.fullName,
        Mobile: m.mobileNumber,
        Plan: m.planName,
        'Expiry Date': m.expiryDate,
        'Days Expired': m.remainingDays !== null ? Math.abs(m.remainingDays) : '',
      }),
    ),
  );
  XLSX.utils.book_append_sheet(wb, s7, 'Expired Memberships');

  XLSX.writeFile(wb, `MUFSA-GYM-Full-Report-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportAttendanceToExcel(records: AttendanceRecord[]) {
  const s = XLSX.utils.json_to_sheet(
    records.map((a, idx) =>
      sanitizeRow({
        'S.No': idx + 1,
        Date: a.date,
        'Member ID': a.memberCode,
        'Member Name': a.memberName,
        'Check In': formatTimeIST(a.checkInTime),
        'Check Out': a.checkOutTime ? formatTimeIST(a.checkOutTime) : 'Inside Gym',
        'Membership Status': a.membershipStatusAtCheckIn,
      }),
    ),
  );
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, s, 'Attendance');
  XLSX.writeFile(wb, `MUFSA-GYM-Attendance-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function generatePaymentReceiptPDF(payment: Payment, settings: GymSettings) {
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });

  doc.setFillColor(12, 12, 15);
  doc.rect(0, 0, 148, 36, 'F');
  doc.setFillColor(139, 92, 246);
  doc.rect(0, 35, 148, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(settings.gymName || 'MUFSA GYM', 12, 16);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(190, 185, 210);
  doc.text(settings.tagline || 'TRAIN HARD. STAY STRONG.', 12, 22);
  doc.text(settings.address || '', 12, 28);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('PAYMENT RECEIPT', 136, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(payment.receiptNumber, 136, 22, { align: 'right' });

  doc.setTextColor(25, 25, 30);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Received From', 12, 48);
  doc.setFont('helvetica', 'normal');
  doc.text(`${payment.memberName} (${payment.memberCode})`, 12, 54);
  doc.text(`Payment Date: ${formatDateIST(payment.paymentDate)}`, 12, 61);

  autoTable(doc, {
    startY: 70,
    head: [['Description', 'Method', 'Reference', 'Amount']],
    body: [
      [
        payment.notes || 'Gym Membership Payment',
        payment.paymentMethod,
        payment.transactionRef || '—',
        formatINR(payment.amount),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [109, 40, 217], textColor: [255, 255, 255] },
    styles: { fontSize: 9, cellPadding: 4 },
    margin: { left: 12, right: 12 },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 105;

  doc.setFillColor(244, 243, 255);
  doc.rect(12, finalY + 6, 124, 14, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(109, 40, 217);
  doc.text('Total Received', 16, finalY + 15);
  doc.text(formatINR(payment.amount), 132, finalY + 15, { align: 'right' });

  doc.setTextColor(100, 100, 110);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(settings.receiptFooter || 'Thank you for training with MUFSA GYM.', 12, finalY + 34, {
    maxWidth: 124,
  });
  doc.text(`Contact: ${settings.contactNumber} | ${settings.email}`, 12, finalY + 46);

  doc.save(`${payment.receiptNumber}-${payment.memberCode}.pdf`);
}

export function generateMembershipCardPDF(member: MemberDirectoryRow, settings: GymSettings) {
  const doc = new jsPDF({ unit: 'mm', format: [85.6, 54], orientation: 'landscape' });

  doc.setFillColor(10, 10, 13);
  doc.rect(0, 0, 85.6, 54, 'F');
  doc.setFillColor(139, 92, 246);
  doc.rect(0, 0, 85.6, 4, 'F');
  doc.rect(0, 50, 85.6, 4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(settings.gymName || 'MUFSA GYM', 6, 13);
  doc.setFontSize(6);
  doc.setTextColor(167, 139, 250);
  doc.text('MEMBER ACCESS CARD', 79.6, 12.5, { align: 'right' });

  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(member.fullName, 6, 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(200, 200, 210);
  doc.text(`ID: ${member.memberCode}`, 6, 31);
  doc.text(`Plan: ${member.planName}`, 6, 36.5);
  doc.text(`Valid Until: ${formatDateIST(member.expiryDate)}`, 6, 42);
  doc.text(`Batch: ${member.batch}`, 52, 42);

  doc.save(`${member.memberCode}-Membership-Card.pdf`);
}

export function generateTableReportPDF(
  title: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  filename: string,
  settings: GymSettings,
) {
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFillColor(12, 12, 16);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`${settings.gymName || 'MUFSA GYM'} — ${title}`, 14, 15);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(190, 190, 205);
  doc.text(`Generated: ${formatDateIST(new Date().toISOString())}`, 14, 21);

  autoTable(doc, {
    startY: 32,
    head: [headers],
    body: rows,
    theme: 'striped',
    headStyles: { fillColor: [109, 40, 217] },
    styles: { fontSize: 8 },
  });

  doc.save(filename);
}

export async function generateQRPosterPDF(registrationUrl: string, settings: GymSettings) {
  const qrDataUrl = await QRCode.toDataURL(registrationUrl, {
    width: 1000,
    margin: 4,
    errorCorrectionLevel: 'H',
    color: { dark: '#000000', light: '#FFFFFF' },
  });

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  // Full obsidian dark background
  doc.setFillColor(8, 8, 8);
  doc.rect(0, 0, 210, 297, 'F');

  // Subtle violet top & bottom accent bands
  doc.setFillColor(139, 92, 246);
  doc.rect(0, 0, 210, 6, 'F');
  doc.rect(0, 291, 210, 6, 'F');

  // Brand heading
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(36);
  doc.text(settings.gymName || 'MUFSA GYM', 105, 42, { align: 'center' });

  doc.setFontSize(13);
  doc.setTextColor(167, 139, 250);
  doc.text(settings.tagline || 'TRAIN HARD. STAY STRONG.', 105, 53, { align: 'center' });

  doc.setDrawColor(139, 92, 246);
  doc.setLineWidth(0.6);
  doc.line(65, 63, 145, 63);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('SCAN TO REGISTER', 105, 82, { align: 'center' });

  // Pure white high-contrast QR panel with generous quiet zone
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(40, 96, 130, 130, 6, 6, 'F');
  doc.addImage(qrDataUrl, 'PNG', 48, 104, 114, 114);

  doc.setTextColor(225, 225, 232);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(14);
  doc.text('Register using your mobile phone.', 105, 246, { align: 'center' });

  doc.setTextColor(161, 161, 170);
  doc.setFontSize(10);
  doc.text('No app installation or account required.', 105, 254, { align: 'center' });

  doc.setTextColor(139, 92, 246);
  doc.setFontSize(9);
  doc.text(registrationUrl, 105, 268, { align: 'center', maxWidth: 170 });

  doc.setTextColor(130, 130, 140);
  doc.setFontSize(9);
  doc.text(`${settings.address}  •  ${settings.contactNumber}`, 105, 280, { align: 'center' });

  doc.save('MUFSA-GYM-Registration-Poster.pdf');
}
