import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Lock, AlertCircle, ArrowLeft } from 'lucide-react';
import { InputField, inputClass, PageSkeleton } from '../components/BrandUI.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { apiRequest } from '../lib/api.ts';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();

  const [mode, setMode] = useState<'loading' | 'enter' | 'success' | 'error'>('loading');
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Recover the token from the URL query string on mount.
  useEffect(() => {
    const raw = searchParams.get('token') ?? '';
    if (raw) {
      setToken(raw);
    }
  }, [searchParams]);

  // Detect whether Supabase auth is configured by calling the status endpoint.
  useEffect(() => {
    let mounted = true;
    const check = async () => {
      try {
        const status = await apiRequest<{ mode: string }>('/api/auth/status');
        if (mounted) {
          if (status.mode !== 'supabase') {
            setMode('error');
            setError('Password reset is only available when Supabase Authentication is configured.');
          } else {
            if (token) {
              setMode('enter');
            } else {
              setMode('error');
              setError('No recovery token was found in this link.');
            }
          }
        }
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
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setError('No recovery token. Please open the recovery link again.');
      return;
    }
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
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword, confirmPassword }),
      });
      setMode('success');
      toast('success', 'Password updated', 'You can now sign in with your new password.');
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
