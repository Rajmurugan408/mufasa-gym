import type {
  MembershipStatus,
  PaymentStatus,
} from '../types/gym.ts';

export const GYM_TIMEZONE = 'Asia/Kolkata';

/**
 * Returns YYYY-MM-DD in Asia/Kolkata timezone.
 */
export function getTodayIST(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: GYM_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

/**
 * Returns YYYY-MM in Asia/Kolkata timezone.
 */
export function getMonthKeyIST(dateStr?: string): string {
  const target = dateStr ? dateStr.slice(0, 7) : getTodayIST().slice(0, 7);
  return target;
}

/**
 * Formats an ISO timestamp or date string into readable IST date.
 */
export function formatDateIST(input: string | null | undefined): string {
  if (!input) return '—';
  const date = input.length === 10 ? new Date(`${input}T00:00:00+05:30`) : new Date(input);
  if (Number.isNaN(date.getTime())) return input;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: GYM_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Formats an ISO timestamp into readable IST time (e.g., 06:42 AM).
 */
export function formatTimeIST(input: string | null | undefined): string {
  if (!input) return '—';
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: GYM_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Formats Indian Rupee amounts cleanly without decimals when whole numbers.
 */
export function formatINR(amount: number | null | undefined): string {
  const value = Number.isFinite(amount) ? Number(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: value % 1 === 0 ? 0 : 2,
  }).format(value);
}

/**
 * Formats sequential codes like REG-000001, MFG-000001, RCP-000001.
 */
export function formatSequentialCode(prefix: string, num: number, pad = 6): string {
  const cleanNum = Math.max(1, Math.floor(num));
  return `${prefix}-${String(cleanNum).padStart(pad, '0')}`;
}

/**
 * Normalizes and validates Indian mobile numbers (10 digits starting with 6-9).
 * Accepts optional +91, 91, 0 prefix, spaces, or dashes.
 */
export function normalizeIndianMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function isValidIndianMobile(raw: string): boolean {
  const normalized = normalizeIndianMobile(raw);
  return /^[6-9]\d{9}$/.test(normalized);
}

/**
 * Calculates age from YYYY-MM-DD relative to reference date (defaults to today IST).
 * Returns null for invalid or future dates.
 */
export function calculateAgeFromDOB(dob: string, refDateStr: string = getTodayIST()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [by, bm, bd] = dob.split('-').map(Number);
  const [ry, rm, rd] = refDateStr.split('-').map(Number);
  if (!by || !bm || !bd || bm < 1 || bm > 12 || bd < 1 || bd > 31) return null;

  const birthDate = new Date(Date.UTC(by, bm - 1, bd));
  if (
    birthDate.getUTCFullYear() !== by ||
    birthDate.getUTCMonth() !== bm - 1 ||
    birthDate.getUTCDate() !== bd
  ) {
    return null;
  }

  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) {
    age -= 1;
  }
  if (age < 0 || age > 120) return null;
  return age;
}

/**
 * Calculates adult BMI (only when age >= 18).
 */
export function calculateAdultBMI(
  heightCm: number,
  weightKg: number,
  age: number | null,
): number | null {
  if (age === null || age < 18) return null;
  if (!Number.isFinite(heightCm) || !Number.isFinite(weightKg) || heightCm <= 0 || weightKg <= 0) {
    return null;
  }
  const heightM = heightCm / 100;
  const bmi = weightKg / (heightM * heightM);
  if (!Number.isFinite(bmi) || bmi <= 0 || bmi > 150) return null;
  return Math.round(bmi * 10) / 10;
}

export function getBMICategory(bmi: number | null): string {
  if (bmi === null) return 'Calculated for adults (18+)';
  if (bmi < 18.5) return 'Underweight';
  if (bmi < 25) return 'Normal Weight';
  if (bmi < 30) return 'Overweight';
  return 'Obese';
}

/**
 * Adds N calendar months to YYYY-MM-DD with accurate month-end clamping.
 * Example: 2026-01-31 + 1 month -> 2026-02-28 (or 2024-02-29 in leap years).
 */
export function addCalendarMonths(startDateStr: string, months: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDateStr)) {
    throw new Error(`Invalid date format: ${startDateStr}`);
  }
  const [y, m, d] = startDateStr.split('-').map(Number);
  const totalMonths = (m - 1) + Math.floor(months);
  const targetYear = y + Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12; // 0-indexed
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  const mm = String(targetMonth + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

/**
 * Adds N calendar days to YYYY-MM-DD.
 */
export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Computes exact day difference (target - base) using UTC midnight dates.
 */
export function diffDays(baseDateStr: string, targetDateStr: string): number {
  const [by, bm, bd] = baseDateStr.split('-').map(Number);
  const [ty, tm, td] = targetDateStr.split('-').map(Number);
  const baseMs = Date.UTC(by, bm - 1, bd);
  const targetMs = Date.UTC(ty, tm - 1, td);
  return Math.round((targetMs - baseMs) / (1000 * 60 * 60 * 24));
}

/**
 * Determines the official start date when renewing a membership:
 * - Active membership (expiry >= today): extends from day after current expiry.
 * - Expired membership: uses admin-selected start date (defaults to today IST).
 */
export function resolveRenewalStartDate(
  currentExpiryDate: string | null,
  chosenStartDate: string,
  todayStr: string = getTodayIST(),
): string {
  if (currentExpiryDate && diffDays(todayStr, currentExpiryDate) >= 0) {
    return addDays(currentExpiryDate, 1);
  }
  return chosenStartDate || todayStr;
}

/**
 * Calculates final fee, pending balance, and payment status safely.
 */
export function calculatePaymentBreakdown(
  membershipPrice: number,
  discount: number,
  totalPaid: number,
): { finalAmount: number; balance: number; paymentStatus: PaymentStatus } {
  const safePrice = Math.max(0, Number.isFinite(membershipPrice) ? membershipPrice : 0);
  const safeDiscount = Math.max(0, Math.min(safePrice, Number.isFinite(discount) ? discount : 0));
  const finalAmount = Math.round((safePrice - safeDiscount) * 100) / 100;
  const safePaid = Math.max(0, Number.isFinite(totalPaid) ? totalPaid : 0);
  const balance = Math.max(0, Math.round((finalAmount - safePaid) * 100) / 100);

  let paymentStatus: PaymentStatus = 'Unpaid';
  if (finalAmount === 0 || balance === 0) {
    paymentStatus = 'Paid';
  } else if (safePaid > 0) {
    paymentStatus = 'Partially Paid';
  }
  return { finalAmount, balance, paymentStatus };
}

/**
 * Derives remaining days and human-readable membership status.
 */
export function computeMembershipState(
  expiryDate: string | null | undefined,
  isArchived: boolean,
  todayStr: string = getTodayIST(),
): { remainingDays: number | null; membershipStatus: MembershipStatus } {
  if (isArchived) {
    return {
      remainingDays: expiryDate ? diffDays(todayStr, expiryDate) : null,
      membershipStatus: 'Inactive',
    };
  }
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
    return { remainingDays: null, membershipStatus: 'Inactive' };
  }
  const remaining = diffDays(todayStr, expiryDate);
  if (remaining < 0) {
    return { remainingDays: remaining, membershipStatus: 'Expired' };
  }
  if (remaining <= 7) {
    return { remainingDays: remaining, membershipStatus: 'Expiring Soon' };
  }
  return { remainingDays: remaining, membershipStatus: 'Active' };
}

/**
 * Neutralizes spreadsheet formula injection (OWASP CSV/Excel injection defense).
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number | boolean {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Builds a WhatsApp click-to-chat reminder URL with Indian country code prefix.
 */
export function buildWhatsAppReminderUrl(
  mobile: string,
  template: string,
  vars: { memberName: string; expiryDate: string; gymName?: string },
): string {
  const normalized = normalizeIndianMobile(mobile);
  const phone = normalized.length === 10 ? `91${normalized}` : mobile.replace(/\D/g, '');
  const message = template
    .replaceAll('[Member Name]', vars.memberName)
    .replaceAll('[Expiry Date]', vars.expiryDate)
    .replaceAll('[Gym Name]', vars.gymName || 'MUFSA GYM');
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

/**
 * Checks whether a DOB matches today's month and day (for Today's Birthdays widget).
 */
export function isBirthdayToday(dob: string, todayStr: string = getTodayIST()): boolean {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  return dob.slice(5, 10) === todayStr.slice(5, 10);
}

/**
 * Sanitizes dynamic URLs before placing into href/src attributes.
 */
export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  if (url.startsWith('data:image/png;base64,') || url.startsWith('data:image/jpeg;base64,') || url.startsWith('data:image/webp;base64,')) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Validates whether a URL points to localhost (used to warn on production QR codes).
 */
export function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0' ||
      parsed.hostname.endsWith('.local')
    );
  } catch {
    return false;
  }
}
