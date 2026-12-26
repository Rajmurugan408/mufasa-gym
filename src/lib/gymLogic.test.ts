import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCalendarMonths,
  calculateAdultBMI,
  calculateAgeFromDOB,
  calculatePaymentBreakdown,
  computeMembershipState,
  formatINR,
  formatSequentialCode,
  isValidIndianMobile,
  normalizeIndianMobile,
  resolveRenewalStartDate,
  sanitizeSpreadsheetCell,
  buildWhatsAppReminderUrl,
} from './gymLogic.ts';

test('Indian mobile validation and normalization', () => {
  assert.equal(normalizeIndianMobile('+91 98765-43210'), '9876543210');
  assert.equal(normalizeIndianMobile('09876543210'), '9876543210');
  assert.equal(isValidIndianMobile('9876543210'), true);
  assert.equal(isValidIndianMobile('+91 61234 56789'), true);
  assert.equal(isValidIndianMobile('5876543210'), false);
  assert.equal(isValidIndianMobile('12345'), false);
});

test('Age calculation from DOB handles future dates and birthdays accurately', () => {
  assert.equal(calculateAgeFromDOB('2000-06-15', '2026-06-14'), 25);
  assert.equal(calculateAgeFromDOB('2000-06-15', '2026-06-15'), 26);
  assert.equal(calculateAgeFromDOB('2030-01-01', '2026-12-25'), null);
  assert.equal(calculateAgeFromDOB('2000-02-30', '2026-12-25'), null);
});

test('Adult BMI calculation skips minors and rounds to 1 decimal', () => {
  assert.equal(calculateAdultBMI(175, 70, 25), 22.9);
  assert.equal(calculateAdultBMI(175, 70, 17), null);
  assert.equal(calculateAdultBMI(0, 70, 25), null);
  assert.equal(calculateAdultBMI(175, -5, 25), null);
});

test('Calendar month addition handles month-end and leap years', () => {
  assert.equal(addCalendarMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addCalendarMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addCalendarMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(addCalendarMonths('2026-03-15', 12), '2027-03-15');
});

test('Renewal start date extends active memberships and uses chosen date when expired', () => {
  assert.equal(resolveRenewalStartDate('2026-12-30', '2026-12-25', '2026-12-25'), '2026-12-31');
  assert.equal(resolveRenewalStartDate('2026-12-20', '2026-12-26', '2026-12-25'), '2026-12-26');
  assert.equal(resolveRenewalStartDate(null, '2026-12-25', '2026-12-25'), '2026-12-25');
});

test('Payment breakdown computes final amount, balance, and status', () => {
  assert.deepEqual(calculatePaymentBreakdown(6000, 500, 5500), {
    finalAmount: 5500,
    balance: 0,
    paymentStatus: 'Paid',
  });
  assert.deepEqual(calculatePaymentBreakdown(6000, 500, 2000), {
    finalAmount: 5500,
    balance: 3500,
    paymentStatus: 'Partially Paid',
  });
  assert.deepEqual(calculatePaymentBreakdown(6000, 1000, 0), {
    finalAmount: 5000,
    balance: 5000,
    paymentStatus: 'Unpaid',
  });
});

test('Membership status classifies Active, Expiring Soon, Expired, and Inactive', () => {
  assert.deepEqual(computeMembershipState('2027-01-25', false, '2026-12-25'), {
    remainingDays: 31,
    membershipStatus: 'Active',
  });
  assert.deepEqual(computeMembershipState('2026-12-30', false, '2026-12-25'), {
    remainingDays: 5,
    membershipStatus: 'Expiring Soon',
  });
  assert.deepEqual(computeMembershipState('2026-12-20', false, '2026-12-25'), {
    remainingDays: -5,
    membershipStatus: 'Expired',
  });
  assert.equal(computeMembershipState('2027-01-25', true, '2026-12-25').membershipStatus, 'Inactive');
});

test('Spreadsheet formula injection sanitizer prefixes dangerous leading chars', () => {
  assert.equal(sanitizeSpreadsheetCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeSpreadsheetCell('+919876543210'), "'+919876543210");
  assert.equal(sanitizeSpreadsheetCell('@cmd'), "'@cmd");
  assert.equal(sanitizeSpreadsheetCell('Aarav Sharma'), 'Aarav Sharma');
  assert.equal(sanitizeSpreadsheetCell(4500), 4500);
});

test('Sequential codes, INR formatting, and WhatsApp reminder URL', () => {
  assert.equal(formatSequentialCode('REG', 1), 'REG-000001');
  assert.equal(formatSequentialCode('MFG', 42), 'MFG-000042');
  assert.match(formatINR(125000), /1,25,000/);
  const url = buildWhatsAppReminderUrl('9876543210', 'Hi [Member Name], expires [Expiry Date]', {
    memberName: 'Rohan',
    expiryDate: '31 Dec 2026',
  });
  assert.ok(url.startsWith('https://wa.me/919876543210?text='));
  assert.ok(decodeURIComponent(url).includes('Hi Rohan, expires 31 Dec 2026'));
});
