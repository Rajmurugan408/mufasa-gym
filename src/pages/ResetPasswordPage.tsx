import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Lock, AlertCircle, ArrowLeft } from 'lucide-react';
import { InputField, inputClass } from '../components/BrandUI.tsx';
import { useToast } from '../context/ToastContext.tsx';

async function readRecoveryToken(): Promise<string | null> {
  const url = typeof window !== 'undefined' ? window.location.href : '';
  const rawToken = new URLSearchParams(window.location.search).get('token');

  if (rawToken) {
    return rawToken;
  }

  // Supabase recovery links can arrive as a URL fragment:
  //   https://.../reset-password/#_=                  (trivial)
  //   https://.../reset-password/?_escaped_fragment_= (SSR fallback)
  //   https://.../reset-password/#access_token=...&refresh_token=...&type=recovery
  try {
    const fragment = window.location.hash.slice(1);
    if (fragment) {
      const params = new URLSearchParams(fragment);
      const access = params.get('access_token');
      if (access) return access;
      const escaped = params.get('_escaped_fragment_');
      return escaped ?? null;
    }
  } catch {
    return null;
  }

  return null;
}

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [mode, setMode] = useState<'loading' | 'enter' | 'success' | 'error'>('loading');
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;

    const check = async () => {
      try {
        const status = await fetch('/api/auth/status', {
          method: 'GET',
          headers: { Accept: 'application/json' },
          credentials: 'include',
        }).then((res) => res.json());

        if (!mounted) return;

        if (status.mode !== 'supabase') {
          setMode('error');
          setError('Password reset is only available when Supabase Authentication is configured.');
          return;
        }

        const token = await readRecoveryToken();
        if (!token) {
          setMode('error');
          setError('No recovery token was found in this link.');
          return;
        }

        // Validate the token immediately; keep the page in "enter" only if it is usable.
        try {
          const validate = await fetch('/api/auth/reset-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ token, newPassword: 'x'.repeat(8), confirmPassword: 'x'.repeat(8) }),
          });

          if (!validate.ok) {
            const body = await validate.json().catch(() => ({}));
            const serverError = typeof body?.error === 'string' ? body.error : 'Invalid or expired recovery link.';

            if (serverError.includes('expired')) {
              setMode('error');
              setError('This recovery link has expired. Request a new one.');
              return;
            }
            if (serverError.includes('invalid') || serverError.includes('already been used')) {
              setMode('error');
              setError('This recovery link is invalid or has already been used.');
              return;
            }

            setMode('error');
            setError(serverError);
            return;
          }
        } catch {
          // If validation fails due to network, still let the user type the password;
          // the real submit will surface the same error.
        }

        setMode('enter');
      } catch {
        if (mounted) {
          setMode('error');
          setError('Could not reach the server. Please check your connection and try again.');
        }
      }
    };

    check();
    return () => {
      mounted = false;
    };
  }, []);

  const stripRecoveryTokensFromUrl = (): void => {
    if (typeof window === 'undefined') return;
    if (!window.location.search && !window.location.hash) return;
    try {
      const search = window.location.search.replace(/token=[^&]*/g, '').replace(/&+$/, '');
      const hash = window.location.hash.replace(/access_token[^&]*&?/g, '').replace(/refresh_token[^&]*&?/g, '').replace(/type=[^&]*&?/g, '').replace(/&+$/, '');
      window.history.replaceState({}, document.title, window.location.pathname + search + hash);
    } catch {
      // ignore history errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast('error', 'New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('error', 'Passwords do not match');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const token = await readRecoveryToken();
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token: token ?? '', newPassword, confirmPassword }),
      });

      const body = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg = typeof body?.error === 'string' ? body.error : 'Password update failed.';
        setError(msg);
        toast('error', 'Password update failed', msg);
        return;
      }

      setMode('success');
      toast('success', 'Password updated', 'You can now sign in with your new password.');
      stripRecoveryTokensFromUrl();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Password update failed.';
      setError(msg);
      toast('error', 'Password update failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackToLogin = () => {
    navigate('/login', { replace: true });
  };

  if (mode === 'loading') {
    return (
      <div className="min-h-screen bg-[#080808] text-white flex items-center justify-center p-6">
        <Loader2 className="w-8 h-8 text-[#8B5CF6] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#080808] text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="text-center mb-8">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to sign in
          </Link>
        </div>

        {/* Error state */}
        {mode === 'error' && (
          <div className="rounded-2xl bg-[#151518] border border-white/[0.08] p-6">
            <div className="flex flex-col items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-rose-500/15 flex items-center justify-center">
                <AlertCircle className="w-6 h-6 text-rose-400" />
              </div>
              <h1 className="font-display text-xl font-bold text-white">Reset Link Problem</h1>
            </div>
            <p className="text-sm text-[#A1A1AA] leading-relaxed text-center">{error}</p>
            <button
              type="button"
              onClick={handleBackToLogin}
              className="mt-6 w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              Back to Sign In
            </button>
          </div>
        )}

        {/* Enter new password state */}
        {mode === 'enter' && (
          <div className="rounded-2xl bg-[#151518] border border-white/[0.08] p-6">
            <div className="flex items-center gap-2 mb-2">
              <Lock className="w-4 h-4 text-[#8B5CF6]" />
              <h1 className="font-display text-lg font-semibold text-white">Choose a New Password</h1>
            </div>
            <p className="text-xs text-[#A1A1AA] mb-5 leading-relaxed">
              Enter a new password for your administrator account. It must be at least 8 characters.
            </p>

            {error && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-300 mb-4">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <InputField label="New Password" required>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={inputClass}
                />
              </InputField>

              <InputField label="Confirm New Password" required>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your new password"
                  className={inputClass}
                />
              </InputField>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>

            <p className="mt-4 text-center text-xs text-[#A1A1AA]">
              By continuing, you confirm that you requested this password change.
            </p>
          </div>
        )}

        {/* Success state */}
        {mode === 'success' && (
          <div className="rounded-2xl bg-[#151518] border border-white/[0.08] p-6 text-center">
            <div className="flex flex-col items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-emerald-500/15 flex items-center justify-center">
                <Lock className="w-6 h-6 text-emerald-400" />
              </div>
              <h1 className="font-display text-xl font-bold text-white">Password Updated</h1>
            </div>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              Your administrator password has been changed. You can now sign in with your new password.
            </p>
            <button
              type="button"
              onClick={handleBackToLogin}
              className="mt-6 w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              Go to Sign In
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
