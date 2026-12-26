import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCircle2, Copy, Home, Printer } from 'lucide-react';
import { formatDateIST } from '../lib/gymLogic.ts';

interface SuccessState {
  registrationCode: string;
  submittedAt: string;
  fullName?: string;
  preferredPlanName?: string;
}

export default function SuccessPage() {
  const location = useLocation();
  const state = location.state as SuccessState | null;
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!state?.registrationCode) return;
    try {
      await navigator.clipboard.writeText(state.registrationCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="min-h-screen bg-[#080808] text-white flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl bg-[#151518] border border-white/[0.08] p-8 text-center">
        <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/15 flex items-center justify-center mb-5">
          <CheckCircle2 className="w-8 h-8 text-emerald-400" />
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
          Registration Successful!
        </h1>
        <p className="text-sm text-[#A78BFA] font-medium mt-2">
          Welcome to MUFSA GYM.
        </p>
        <p className="text-sm text-zinc-300 mt-4 leading-relaxed max-w-md mx-auto">
          Your details have been submitted successfully. Please contact the gym reception to
          activate your membership.
        </p>

        {state?.registrationCode ? (
          <div className="mt-7 rounded-xl bg-[#0D0D10] border border-white/10 p-5">
            <p className="text-xs text-[#A1A1AA]">Your Registration ID</p>
            <div className="mt-1.5 font-mono text-2xl sm:text-3xl font-semibold text-white tracking-wider tabular-nums">
              {state.registrationCode}
            </div>
            {(state.preferredPlanName || state.submittedAt) && (
              <p className="text-xs text-[#A1A1AA] mt-2">
                {state.preferredPlanName ? `${state.preferredPlanName} · ` : ''}
                {state.submittedAt ? formatDateIST(state.submittedAt) : ''}
              </p>
            )}
            <div className="mt-4 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 text-xs font-medium text-white transition-colors"
              >
                <Copy className="w-3.5 h-3.5 text-[#8B5CF6]" />
                {copied ? 'Copied' : 'Copy ID'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="no-print inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#1C1C21] hover:bg-white/10 text-xs font-medium text-white transition-colors"
              >
                <Printer className="w-3.5 h-3.5 text-[#8B5CF6]" />
                Print
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-7 rounded-xl bg-[#0D0D10] border border-white/10 p-5 text-sm text-[#A1A1AA]">
            If you just completed your form, please check with reception using your registered
            mobile number.
          </div>
        )}

        <div className="no-print mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-medium transition-colors"
          >
            <Home className="w-4 h-4" />
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
