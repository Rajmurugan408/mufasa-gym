import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Loader2, Upload, User } from 'lucide-react';
import type { FitnessGoal, Gender, GymBatch, MembershipPlan } from '../types/gym.ts';
import { apiRequest, ApiError } from '../lib/api.ts';
import {
  calculateAdultBMI,
  calculateAgeFromDOB,
  formatINR,
  getBMICategory,
  getTodayIST,
  isValidIndianMobile,
  normalizeIndianMobile,
} from '../lib/gymLogic.ts';
import {
  BATCH_OPTIONS,
  FITNESS_GOAL_OPTIONS,
  GENDER_OPTIONS,
} from '../lib/validation.ts';
import { COUNTRY_CODE_OPTIONS, normalizeWhatsAppE164 } from '../lib/whatsappLogic.ts';
import { InputField, inputClass, selectClass, textareaClass } from '../components/BrandUI.tsx';
import { useToast } from '../context/ToastContext.tsx';

interface PublicConfigResponse {
  settings: {
    gymName: string;
    tagline: string;
    registrationTerms: string;
    privacyPolicy: string;
  };
  plans: MembershipPlan[];
}

const STEPS = [
  { id: 1, title: 'Personal Info', shortTitle: 'Personal' },
  { id: 2, title: 'Fitness Profile', shortTitle: 'Fitness' },
  { id: 3, title: 'Membership', shortTitle: 'Plan' },
  { id: 4, title: 'Review & Submit', shortTitle: 'Review' },
];

export default function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();

  const [step, setStep] = useState(1);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [gymName, setGymName] = useState('MUFSA GYM');
  const [termsText, setTermsText] = useState('');
  const [privacyText, setPrivacyText] = useState('');
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sameAsMobile, setSameAsMobile] = useState(true);

  const [form, setForm] = useState({
    fullName: '',
    dateOfBirth: '',
    gender: 'Male' as Gender,
    mobileNumber: '',
    whatsappCountryCode: '+91',
    whatsappNumber: '',
    whatsappOptIn: false,
    email: '',
    address: '',
    emergencyContactName: '',
    emergencyContactNumber: '',
    profilePhotoUrl: '',

    heightCm: '',
    weightKg: '',
    fitnessGoal: 'General Fitness' as FitnessGoal,
    previousGymExperience: false,
    experienceDuration: '',
    personalTrainerRequired: false,
    preferredWorkoutTime: '06:30 AM',
    medicalConditions: '',
    previousInjuries: '',

    preferredJoiningDate: getTodayIST(),
    preferredPlanId: searchParams.get('plan') || '',
    batch: 'Morning' as GymBatch,
    additionalNotes: '',

    privacyConsent: false,
    termsAccepted: false,
    website: '', // honeypot
  });

  useEffect(() => {
    apiRequest<PublicConfigResponse>('/api/public/config')
      .then((res) => {
        setPlans(res.plans);
        setGymName(res.settings.gymName);
        setTermsText(res.settings.registrationTerms);
        setPrivacyText(res.settings.privacyPolicy);
        const paramPlan = searchParams.get('plan');
        setForm((prev) => ({
          ...prev,
          preferredPlanId:
            (paramPlan && res.plans.some((p) => p.id === paramPlan) && paramPlan) ||
            prev.preferredPlanId ||
            res.plans[0]?.id ||
            '',
        }));
      })
      .catch(() => {
        toast('error', 'Unable to load membership plans', 'Please refresh the page.');
      })
      .finally(() => setLoadingPlans(false));
  }, [searchParams, toast]);

  const age = useMemo(
    () => (form.dateOfBirth ? calculateAgeFromDOB(form.dateOfBirth) : null),
    [form.dateOfBirth],
  );

  const bmi = useMemo(
    () =>
      calculateAdultBMI(Number(form.heightCm), Number(form.weightKg), age),
    [form.heightCm, form.weightKg, age],
  );

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === form.preferredPlanId) || null,
    [plans, form.preferredPlanId],
  );

  const updateField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'mobileNumber' && sameAsMobile) {
        next.whatsappNumber = String(value);
      }
      return next;
    });
    if (errors[key]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast('error', 'Unsupported image format', 'Please choose a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('error', 'Image too large', 'Please select a photo smaller than 5 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          updateField('profilePhotoUrl', dataUrl);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const validateStep = (targetStep: number): boolean => {
    const nextErrors: Record<string, string> = {};

    if (targetStep === 1) {
      if (form.fullName.trim().length < 2) nextErrors.fullName = 'Full name is required';
      if (!form.dateOfBirth || calculateAgeFromDOB(form.dateOfBirth) === null) {
        nextErrors.dateOfBirth = 'Enter a valid date of birth (not in the future)';
      }
      if (!isValidIndianMobile(form.mobileNumber)) {
        nextErrors.mobileNumber = 'Enter a valid 10-digit Indian mobile number';
      }
      const wa = sameAsMobile ? form.mobileNumber : form.whatsappNumber;
      const waCC = sameAsMobile ? '+91' : form.whatsappCountryCode;
      if (!normalizeWhatsAppE164(wa, waCC)) {
        nextErrors.whatsappNumber =
          waCC === '+91'
            ? 'Enter a valid 10-digit Indian WhatsApp number'
            : 'Enter a valid international WhatsApp number';
      }
      if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
        nextErrors.email = 'Enter a valid email address';
      }
      if (form.address.trim().length < 5) nextErrors.address = 'Residential address is required';
      if (form.emergencyContactName.trim().length < 2) {
        nextErrors.emergencyContactName = 'Emergency contact name is required';
      }
      if (!isValidIndianMobile(form.emergencyContactNumber)) {
        nextErrors.emergencyContactNumber = 'Enter a valid 10-digit emergency number';
      }
    }

    if (targetStep === 2) {
      const h = Number(form.heightCm);
      const w = Number(form.weightKg);
      if (!Number.isFinite(h) || h < 50 || h > 260) {
        nextErrors.heightCm = 'Enter height between 50 and 260 cm';
      }
      if (!Number.isFinite(w) || w < 20 || w > 300) {
        nextErrors.weightKg = 'Enter weight between 20 and 300 kg';
      }
      if (!form.preferredWorkoutTime.trim()) {
        nextErrors.preferredWorkoutTime = 'Select or enter preferred workout time';
      }
    }

    if (targetStep === 3) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.preferredJoiningDate)) {
        nextErrors.preferredJoiningDate = 'Choose a valid joining date';
      }
      if (!form.preferredPlanId) {
        nextErrors.preferredPlanId = 'Select a membership plan';
      }
    }

    if (targetStep === 4) {
      if (!form.privacyConsent) nextErrors.privacyConsent = 'Privacy consent is required';
      if (!form.termsAccepted) nextErrors.termsAccepted = 'Terms acceptance is required';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleNext = () => {
    if (validateStep(step)) {
      setStep((s) => Math.min(4, s + 1));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    setStep((s) => Math.max(1, s - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!validateStep(1)) {
      setStep(1);
      return;
    }
    if (!validateStep(2)) {
      setStep(2);
      return;
    }
    if (!validateStep(3)) {
      setStep(3);
      return;
    }
    if (!validateStep(4)) return;

    setSubmitting(true);
    try {
      const waCC = sameAsMobile ? '+91' : form.whatsappCountryCode;
      const rawWa = sameAsMobile ? form.mobileNumber : form.whatsappNumber;
      const payload = {
        ...form,
        mobileNumber: normalizeIndianMobile(form.mobileNumber),
        whatsappCountryCode: waCC,
        whatsappNumber: waCC === '+91' ? normalizeIndianMobile(rawWa) : rawWa.trim(),
        whatsappOptIn: form.whatsappOptIn,
        emergencyContactNumber: normalizeIndianMobile(form.emergencyContactNumber),
        heightCm: Number(form.heightCm),
        weightKg: Number(form.weightKg),
      };

      const res = await apiRequest<{
        registrationCode: string;
        submittedAt: string;
        fullName: string;
        preferredPlanName: string;
      }>('/api/registrations/public', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      toast('success', 'Registration submitted', `Reference ID: ${res.registrationCode}`);
      navigate('/success', { state: res, replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        toast('error', 'Could not submit registration', err.message);
        if (err.issues?.length) {
          const map: Record<string, string> = {};
          for (const issue of err.issues) {
            map[issue.path] = issue.message;
          }
          setErrors(map);
        }
      } else {
        toast('error', 'Network error', 'Please check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080808] text-white">
      <header className="sticky top-0 z-30 h-14 bg-[#080808]/95 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-3xl mx-auto h-full px-4 flex items-center justify-between gap-4">
          <Link
            to="/"
            className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap"
          >
            {gymName}
          </Link>
          <span className="text-xs text-[#A1A1AA] tabular-nums whitespace-nowrap">
            Step {step} of 4
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 md:py-12">
        <div className="mb-8">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Welcome to your fitness journey
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1.5">
            Fill in your details to get started. Activation is completed at gym reception.
          </p>
        </div>

        {/* Progress Bar */}
        <div className="mb-8">
          <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full bg-[#8B5CF6] transition-all duration-300"
              style={{ width: `${(step / 4) * 100}%` }}
            />
          </div>
          <div className="grid grid-cols-4 gap-2 mt-3">
            {STEPS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id < step) setStep(s.id);
                }}
                className={`text-left text-xs transition-colors truncate ${
                  s.id === step
                    ? 'text-[#A78BFA] font-semibold'
                    : s.id < step
                      ? 'text-zinc-300 hover:text-white cursor-pointer'
                      : 'text-zinc-500 cursor-default'
                }`}
              >
                <span className="sm:hidden">{s.id}. {s.shortTitle}</span>
                <span className="hidden sm:inline">{s.id}. {s.title}</span>
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl bg-[#151518] border border-white/[0.08] p-5 sm:p-8">
          {/* Honeypot field */}
          <div className="hidden" aria-hidden="true">
            <label>
              Website
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={form.website}
                onChange={(e) => updateField('website', e.target.value)}
              />
            </label>
          </div>

          {step === 1 && (
            <div className="space-y-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Step 1 — Personal Information
              </h2>

              {/* Optional Profile Photo */}
              <div className="flex items-center gap-4 pb-2">
                <div className="w-16 h-16 rounded-xl bg-[#0D0D10] border border-white/12 overflow-hidden flex items-center justify-center shrink-0">
                  {form.profilePhotoUrl ? (
                    <img
                      src={form.profilePhotoUrl}
                      alt="Profile preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-7 h-7 text-zinc-500" />
                  )}
                </div>
                <div>
                  <label className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#1C1C21] hover:bg-white/10 border border-white/12 text-xs font-medium text-white cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5 text-[#8B5CF6]" />
                    Upload Photo (Optional)
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                  <p className="text-xs text-[#A1A1AA] mt-1">JPEG, PNG or WebP. Automatically resized.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField label="Full Name" required error={errors.fullName}>
                  <input
                    type="text"
                    value={form.fullName}
                    onChange={(e) => updateField('fullName', e.target.value)}
                    placeholder="Enter your full name"
                    className={inputClass}
                  />
                </InputField>

                <InputField
                  label="Date of Birth"
                  required
                  error={errors.dateOfBirth}
                  hint={age !== null ? `Age: ${age} yrs` : undefined}
                >
                  <input
                    type="date"
                    max={getTodayIST()}
                    value={form.dateOfBirth}
                    onChange={(e) => updateField('dateOfBirth', e.target.value)}
                    className={inputClass}
                  />
                </InputField>

                <InputField label="Gender" required>
                  <select
                    value={form.gender}
                    onChange={(e) => updateField('gender', e.target.value as Gender)}
                    className={selectClass}
                  >
                    {GENDER_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </InputField>

                <InputField label="Mobile Number" required error={errors.mobileNumber}>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={form.mobileNumber}
                    onChange={(e) => updateField('mobileNumber', e.target.value)}
                    placeholder="10-digit Indian number"
                    className={`${inputClass} tabular-nums`}
                  />
                </InputField>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-zinc-300 cursor-pointer min-h-[40px]">
                <input
                  type="checkbox"
                  checked={sameAsMobile}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSameAsMobile(checked);
                    if (checked) {
                      updateField('whatsappNumber', form.mobileNumber);
                    }
                  }}
                  className="w-4 h-4 rounded border-white/20 bg-[#0D0D10] accent-[#8B5CF6]"
                />
                WhatsApp number is the same as mobile number
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {!sameAsMobile && (
                  <InputField label="WhatsApp Number" required error={errors.whatsappNumber}>
                    <div className="flex gap-2 min-w-0">
                      <select
                        aria-label="WhatsApp country code"
                        value={form.whatsappCountryCode}
                        onChange={(e) => updateField('whatsappCountryCode', e.target.value)}
                        className="h-11 w-24 shrink-0 rounded-lg bg-[#0D0D10] border border-white/12 px-2.5 text-sm text-white tabular-nums focus:outline-none focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6]/60 transition"
                      >
                        {COUNTRY_CODE_OPTIONS.map((cc) => (
                          <option key={cc.code} value={cc.code}>
                            {cc.code}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        inputMode="tel"
                        value={form.whatsappNumber}
                        onChange={(e) => updateField('whatsappNumber', e.target.value)}
                        placeholder={form.whatsappCountryCode === '+91' ? '10-digit WhatsApp number' : 'Phone number'}
                        className="h-11 flex-1 min-w-0 rounded-lg bg-[#0D0D10] border border-white/12 px-3.5 text-sm text-white placeholder:text-zinc-500 tabular-nums focus:outline-none focus:border-[#8B5CF6] focus:ring-1 focus:ring-[#8B5CF6]/60 transition"
                      />
                    </div>
                  </InputField>
                )}

                <InputField label="Email Address" error={errors.email} hint="Optional">
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="you@example.com"
                    className={inputClass}
                  />
                </InputField>
              </div>

              <InputField label="Residential Address" required error={errors.address}>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) => updateField('address', e.target.value)}
                  placeholder="House/Flat no., Street, Area, City"
                  className={textareaClass}
                />
              </InputField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  label="Emergency Contact Name"
                  required
                  error={errors.emergencyContactName}
                >
                  <input
                    type="text"
                    value={form.emergencyContactName}
                    onChange={(e) => updateField('emergencyContactName', e.target.value)}
                    placeholder="Parent / spouse / friend"
                    className={inputClass}
                  />
                </InputField>

                <InputField
                  label="Emergency Contact Number"
                  required
                  error={errors.emergencyContactNumber}
                >
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={form.emergencyContactNumber}
                    onChange={(e) => updateField('emergencyContactNumber', e.target.value)}
                    placeholder="10-digit mobile number"
                    className={`${inputClass} tabular-nums`}
                  />
                </InputField>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Step 2 — Fitness Information
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <InputField label="Height (cm)" required error={errors.heightCm}>
                  <input
                    type="number"
                    min="50"
                    max="260"
                    step="0.1"
                    value={form.heightCm}
                    onChange={(e) => updateField('heightCm', e.target.value)}
                    placeholder="e.g. 175"
                    className={`${inputClass} tabular-nums`}
                  />
                </InputField>

                <InputField label="Weight (kg)" required error={errors.weightKg}>
                  <input
                    type="number"
                    min="20"
                    max="300"
                    step="0.1"
                    value={form.weightKg}
                    onChange={(e) => updateField('weightKg', e.target.value)}
                    placeholder="e.g. 72"
                    className={`${inputClass} tabular-nums`}
                  />
                </InputField>

                <InputField label="Calculated BMI" hint="Adults 18+">
                  <div className="h-11 rounded-lg bg-[#0D0D10] border border-white/10 px-3.5 flex items-center justify-between text-sm">
                    <span className="font-mono tabular-nums text-white">
                      {bmi !== null ? bmi.toFixed(1) : '—'}
                    </span>
                    <span className="text-xs text-[#A78BFA] truncate ml-2">
                      {getBMICategory(bmi)}
                    </span>
                  </div>
                </InputField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField label="Primary Fitness Goal" required>
                  <select
                    value={form.fitnessGoal}
                    onChange={(e) => updateField('fitnessGoal', e.target.value as FitnessGoal)}
                    className={selectClass}
                  >
                    {FITNESS_GOAL_OPTIONS.map((goal) => (
                      <option key={goal} value={goal}>
                        {goal}
                      </option>
                    ))}
                  </select>
                </InputField>

                <InputField
                  label="Preferred Workout Time"
                  required
                  error={errors.preferredWorkoutTime}
                >
                  <input
                    type="text"
                    value={form.preferredWorkoutTime}
                    onChange={(e) => updateField('preferredWorkoutTime', e.target.value)}
                    placeholder="e.g. 06:30 AM or 07:00 PM"
                    className={inputClass}
                  />
                </InputField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <label className="flex items-center gap-3 p-3.5 rounded-lg bg-[#0D0D10] border border-white/10 cursor-pointer min-h-[48px]">
                  <input
                    type="checkbox"
                    checked={form.previousGymExperience}
                    onChange={(e) => updateField('previousGymExperience', e.target.checked)}
                    className="w-4 h-4 accent-[#8B5CF6]"
                  />
                  <span className="text-sm text-zinc-200">Previous gym experience</span>
                </label>

                <label className="flex items-center gap-3 p-3.5 rounded-lg bg-[#0D0D10] border border-white/10 cursor-pointer min-h-[48px]">
                  <input
                    type="checkbox"
                    checked={form.personalTrainerRequired}
                    onChange={(e) => updateField('personalTrainerRequired', e.target.checked)}
                    className="w-4 h-4 accent-[#8B5CF6]"
                  />
                  <span className="text-sm text-zinc-200">Personal trainer required</span>
                </label>
              </div>

              {form.previousGymExperience && (
                <InputField label="Experience Duration" hint="e.g. 6 months, 2 years">
                  <input
                    type="text"
                    value={form.experienceDuration}
                    onChange={(e) => updateField('experienceDuration', e.target.value)}
                    placeholder="How long have you trained previously?"
                    className={inputClass}
                  />
                </InputField>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField label="Medical Conditions" hint="Optional & confidential">
                  <textarea
                    rows={2}
                    value={form.medicalConditions}
                    onChange={(e) => updateField('medicalConditions', e.target.value)}
                    placeholder="Asthma, blood pressure, diabetes, etc."
                    className={textareaClass}
                  />
                </InputField>

                <InputField label="Previous Injuries" hint="Optional & confidential">
                  <textarea
                    rows={2}
                    value={form.previousInjuries}
                    onChange={(e) => updateField('previousInjuries', e.target.value)}
                    placeholder="Knee, shoulder, lower back, etc."
                    className={textareaClass}
                  />
                </InputField>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Step 3 — Membership Details
              </h2>

              <div className="space-y-2">
                <label className="text-sm font-medium text-zinc-200">
                  Preferred Membership Plan <span className="text-[#8B5CF6]">*</span>
                </label>
                {loadingPlans ? (
                  <div className="h-24 rounded-lg bg-[#0D0D10] animate-pulse" />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {plans.map((plan) => {
                      const active = form.preferredPlanId === plan.id;
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => updateField('preferredPlanId', plan.id)}
                          className={`text-left p-4 rounded-xl border transition-colors ${
                            active
                              ? 'bg-[#8B5CF6]/12 border-[#8B5CF6] text-white'
                              : 'bg-[#0D0D10] border-white/10 hover:border-white/25 text-zinc-200'
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-semibold text-sm">{plan.name}</span>
                            <span className="font-mono font-semibold text-sm text-[#A78BFA] tabular-nums">
                              {formatINR(plan.price)}
                            </span>
                          </div>
                          <p className="text-xs text-[#A1A1AA] mt-1">
                            {plan.durationMonths} {plan.durationMonths === 1 ? 'month' : 'months'}
                            {plan.description ? ` · ${plan.description}` : ''}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
                {errors.preferredPlanId && (
                  <p className="text-xs text-rose-400">{errors.preferredPlanId}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputField
                  label="Preferred Joining Date"
                  required
                  error={errors.preferredJoiningDate}
                >
                  <input
                    type="date"
                    value={form.preferredJoiningDate}
                    onChange={(e) => updateField('preferredJoiningDate', e.target.value)}
                    className={inputClass}
                  />
                </InputField>

                <InputField label="Preferred Batch" required>
                  <select
                    value={form.batch}
                    onChange={(e) => updateField('batch', e.target.value as GymBatch)}
                    className={selectClass}
                  >
                    {BATCH_OPTIONS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </InputField>
              </div>

              <InputField label="Additional Notes" hint="Optional">
                <textarea
                  rows={3}
                  value={form.additionalNotes}
                  onChange={(e) => updateField('additionalNotes', e.target.value)}
                  placeholder="Any specific goals, questions, or scheduling notes"
                  className={textareaClass}
                />
              </InputField>

              <p className="text-xs text-[#A1A1AA]">
                Official Member ID, payment status, discounts, and membership activation are
                confirmed exclusively by gym administration at reception.
              </p>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <h2 className="font-display text-lg font-semibold text-white">
                Step 4 — Review & Submit
              </h2>

              <div className="divide-y divide-white/[0.08] rounded-xl bg-[#0D0D10] border border-white/[0.08]">
                <div className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1 text-sm">
                    <p className="text-xs text-[#A78BFA] font-medium">Personal Information</p>
                    <p className="text-white font-medium">
                      {form.fullName} · {age ?? '—'} yrs · {form.gender}
                    </p>
                    <p className="text-[#A1A1AA] text-xs tabular-nums">
                      Mobile: {form.mobileNumber} · WhatsApp:{' '}
                      {sameAsMobile
                        ? `+91 ${form.mobileNumber}`
                        : `${form.whatsappCountryCode} ${form.whatsappNumber}`}
                      {form.whatsappOptIn ? ' · Updates enabled' : ' · Updates off'}
                    </p>
                    <p className="text-[#A1A1AA] text-xs">{form.address}</p>
                    <p className="text-[#A1A1AA] text-xs">
                      Emergency: {form.emergencyContactName} ({form.emergencyContactNumber})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs text-[#A78BFA] hover:text-white whitespace-nowrap"
                  >
                    Edit
                  </button>
                </div>

                <div className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1 text-sm">
                    <p className="text-xs text-[#A78BFA] font-medium">Fitness Profile</p>
                    <p className="text-white font-medium">
                      {form.fitnessGoal} · {form.heightCm} cm · {form.weightKg} kg
                      {bmi !== null ? ` · BMI ${bmi.toFixed(1)}` : ''}
                    </p>
                    <p className="text-[#A1A1AA] text-xs">
                      Time: {form.preferredWorkoutTime} · Experience:{' '}
                      {form.previousGymExperience ? form.experienceDuration || 'Yes' : 'Beginner'} ·
                      PT: {form.personalTrainerRequired ? 'Requested' : 'No'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-xs text-[#A78BFA] hover:text-white whitespace-nowrap"
                  >
                    Edit
                  </button>
                </div>

                <div className="p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1 text-sm">
                    <p className="text-xs text-[#A78BFA] font-medium">Membership Preference</p>
                    <p className="text-white font-medium">
                      {selectedPlan?.name || '—'} ·{' '}
                      {selectedPlan ? formatINR(selectedPlan.price) : '—'}
                    </p>
                    <p className="text-[#A1A1AA] text-xs">
                      Joining: {form.preferredJoiningDate} · Batch: {form.batch}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="text-xs text-[#A78BFA] hover:text-white whitespace-nowrap"
                  >
                    Edit
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <label className="flex items-start gap-3 text-sm text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.privacyConsent}
                    onChange={(e) => updateField('privacyConsent', e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#8B5CF6] shrink-0"
                  />
                  <span>
                    I consent to {gymName} collecting and securely storing my registration details
                    for membership administration.{' '}
                    <span className="text-xs text-[#A1A1AA] block mt-0.5">{privacyText}</span>
                  </span>
                </label>
                {errors.privacyConsent && (
                  <p className="text-xs text-rose-400">{errors.privacyConsent}</p>
                )}

                <label className="flex items-start gap-3 text-sm text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.termsAccepted}
                    onChange={(e) => updateField('termsAccepted', e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#8B5CF6] shrink-0"
                  />
                  <span>
                    I accept the gym terms and conditions.{' '}
                    <span className="text-xs text-[#A1A1AA] block mt-0.5">{termsText}</span>
                  </span>
                </label>
                {errors.termsAccepted && (
                  <p className="text-xs text-rose-400">{errors.termsAccepted}</p>
                )}

                <label className="flex items-start gap-3 text-sm text-zinc-300 cursor-pointer rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3.5">
                  <input
                    type="checkbox"
                    checked={form.whatsappOptIn}
                    onChange={(e) => updateField('whatsappOptIn', e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-emerald-500 shrink-0"
                  />
                  <span>
                    I agree to receive membership confirmation and payment reminders from {gymName}{' '}
                    through WhatsApp.
                    <span className="text-xs text-[#A1A1AA] block mt-0.5">
                      Optional — you can complete registration without agreeing and opt out anytime by
                      replying STOP.
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* Step Navigation Footer */}
          <div className="mt-8 pt-6 border-t border-white/[0.08] flex items-center justify-between gap-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-2 h-11 px-4 rounded-lg border border-white/12 text-sm text-zinc-200 hover:bg-white/5 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            ) : (
              <Link
                to="/"
                className="inline-flex items-center gap-2 h-11 px-3 text-sm text-[#A1A1AA] hover:text-white transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Home
              </Link>
            )}

            {step < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-medium transition-colors"
              >
                Continue
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 h-11 px-6 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-sm font-medium transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Submit Registration
                  </>
                )}
              </button>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
