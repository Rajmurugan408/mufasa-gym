import React, { useState } from 'react';
import type { MembershipStatus, PaymentStatus, RegistrationStatus } from '../types/gym.ts';

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackLabel = 'MUFSA GYM',
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#1C1C24] via-[#151518] to-[#0D0B14] text-[#A1A1AA] text-xs font-medium tracking-wide ${className}`}
        role="img"
        aria-label={alt}
      >
        {fallbackLabel}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function MembershipStatusLabel({ status }: { status: MembershipStatus }) {
  const colorMap: Record<MembershipStatus, string> = {
    Active: 'text-emerald-400',
    'Expiring Soon': 'text-amber-400',
    Expired: 'text-rose-400',
    Inactive: 'text-[#A1A1AA]',
  };
  return (
    <span className={`text-xs font-medium whitespace-nowrap ${colorMap[status]}`}>
      {status}
    </span>
  );
}

export function PaymentStatusLabel({ status }: { status: PaymentStatus }) {
  const colorMap: Record<PaymentStatus, string> = {
    Paid: 'text-emerald-400',
    'Partially Paid': 'text-amber-400',
    Unpaid: 'text-rose-400',
  };
  return (
    <span className={`text-xs font-medium whitespace-nowrap ${colorMap[status]}`}>
      {status}
    </span>
  );
}

export function RegistrationStatusLabel({ status }: { status: RegistrationStatus }) {
  const colorMap: Record<RegistrationStatus, string> = {
    'Pending Approval': 'text-amber-400',
    Approved: 'text-emerald-400',
    Rejected: 'text-rose-400',
  };
  return (
    <span className={`text-xs font-medium whitespace-nowrap ${colorMap[status]}`}>
      {status}
    </span>
  );
}

export function PageSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-4 animate-pulse" aria-label="Loading content">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-24 rounded-xl bg-[#151518] border border-white/[0.06]" />
        ))}
      </div>
      <div className="rounded-xl bg-[#151518] border border-white/[0.06] divide-y divide-white/[0.06]">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-12 px-5 flex items-center gap-4">
            <div className="h-3.5 w-24 bg-white/[0.06] rounded" />
            <div className="h-3.5 w-44 bg-white/[0.06] rounded" />
            <div className="h-3.5 w-20 bg-white/[0.06] rounded ml-auto" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6 rounded-xl bg-[#151518] border border-white/[0.08]">
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="text-sm text-[#A1A1AA] mt-1.5 max-w-md leading-relaxed">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function InputField({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label className="text-sm font-medium text-zinc-200">
          {label}
          {required && <span className="text-[#8B5CF6] ml-1">*</span>}
        </label>
        {hint && <span className="text-xs text-[#A1A1AA]">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}

export const inputClass =
  'w-full h-11 rounded-lg bg-[#0D0D10] border border-white/12 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20 transition-colors';

export const selectClass =
  'w-full h-11 rounded-lg bg-[#0D0D10] border border-white/12 px-3.5 text-sm text-white focus:outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20 transition-colors';

export const textareaClass =
  'w-full rounded-lg bg-[#0D0D10] border border-white/12 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8B5CF6] focus:ring-2 focus:ring-[#8B5CF6]/20 transition-colors';
