import fs from 'node:fs';

const BASE = 'http://localhost:3210';
const env = {};
for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const i = line.indexOf('=');
  if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

async function req(path, opts = {}, cookie = '') {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(opts.headers || {}),
    },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body, setCookie: res.headers.get('set-cookie') || '' };
}

const mobile = '9' + Math.floor(100000000 + Math.random() * 899999999);
const today = new Date().toISOString().slice(0, 10);
const dob = '1995-05-15';

const cfg = await req('/api/public/config');
const plan = cfg.body.plans[0];
console.log('plan:', plan && plan.name);

const regPayload = {
  fullName: 'Test Flow Member',
  dateOfBirth: dob,
  gender: 'Male',
  mobileNumber: mobile,
  whatsappCountryCode: '+91',
  whatsappNumber: mobile,
  whatsappOptIn: false,
  email: '',
  address: 'Test Address Street 123',
  emergencyContactName: 'Test Contact',
  emergencyContactNumber: mobile,
  profilePhotoUrl: '',
  heightCm: 175,
  weightKg: 72,
  fitnessGoal: 'General Fitness',
  previousGymExperience: false,
  experienceDuration: '',
  personalTrainerRequired: false,
  preferredWorkoutTime: '06:00 AM',
  medicalConditions: '',
  previousInjuries: '',
  preferredJoiningDate: today,
  preferredPlanId: plan.id,
  batch: 'Morning',
  additionalNotes: '',
  privacyConsent: true,
  termsAccepted: true,
  website: '',
};

const reg = await req('/api/registrations/public', { method: 'POST', body: JSON.stringify(regPayload) });
console.log('register status:', reg.status, reg.body && reg.body.registrationCode);
if (reg.status !== 201) process.exit(1);

const login = await req('/api/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }),
});
console.log('login status:', login.status);
if (login.status !== 200) process.exit(1);
const cookie = login.setCookie.split(';')[0];

const regs = await req('/api/admin/registrations', {}, cookie);
const target = regs.body.registrations.find((r) => r.registrationCode === reg.body.registrationCode);
console.log('registration found in admin list:', Boolean(target), target && target.status);

const approve = await req(`/api/admin/registrations/${target.id}/approve`, {
  method: 'POST',
  body: JSON.stringify({
    planId: plan.id,
    joiningDate: today,
    startDate: today,
    membershipFee: plan.price,
    discount: 0,
    initialPayment: 500,
    paymentMethod: 'Cash',
    transactionRef: '',
    assignedTrainer: '',
    adminNotes: 'Test approval',
  }),
}, cookie);
console.log('approve status:', approve.status, approve.body && approve.body.member && approve.body.member.memberCode);
if (approve.status !== 201) {
  console.log(JSON.stringify(approve.body));
  process.exit(1);
}

const members = await req('/api/admin/members', {}, cookie);
const found = members.body.members.find((m) => m.mobileNumber === mobile);
console.log('member in members list:', Boolean(found), found && found.memberCode);

const dash = await req('/api/admin/dashboard', {}, cookie);
const inDash = dash.body.recentRegistrations.some((r) => r.registrationCode === reg.body.registrationCode);
console.log('dashboard totalMembers:', dash.body.stats.totalMembers, 'has registration:', inDash);

// double-approve check
const again = await req(`/api/admin/registrations/${target.id}/approve`, {
  method: 'POST',
  body: JSON.stringify({
    planId: plan.id,
    joiningDate: today,
    startDate: today,
    membershipFee: plan.price,
    discount: 0,
    initialPayment: 0,
    paymentMethod: 'Cash',
  }),
}, cookie);
console.log('second approve status (expect 409):', again.status);
