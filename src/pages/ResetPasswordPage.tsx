import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createClient } from '@supabase/supabase-js';
import { Loader2, Lock, AlertCircle, ArrowLeft } from 'lucide-react';
import { InputField, inputClass } from '../components/BrandUI.tsx';
import { useToast } from '../context/ToastContext.tsx';

function getSupabaseBrowserClient() {
  const url = typeof window !== 'undefined' ? window.location.href : '';
  const searchParams = new URLSearchParams(window.location.search);
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }

  return createClient(supabaseUrl, supabaseAnonKey);
}

async function readRecoveryTokens(): Promise<{ access_token: string; refresh_token: string } | null> {
  if (typeof window === 'undefined') return null;
  const fragment = window.location.hash.slice(1);

  if (!fragment) {
    return null;
  }

  const params = new URLSearchParams(fragment);
  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');

  if (!access_token || !refresh_token) {
    return null;
  }

  return { access_token, refresh_token };
}

function stripRecoveryTokensFromUrl(): void {
    if (typeof window === 'undefined') return;
    const { search, hash } = window.location;
    if (!search && !hash) return;
    try {
      // Remove token from query string
      const cleanSearch = search.replace(/token=[^&]*/g, '').replace(/&+$/, '');
      // Remove access_token, refresh_token, type from fragment
      const cleanHash = hash
        .replace(/access_token=[^&]*&?/g, '')
        .replace(/refresh_token=[^&]*&?/g, '')
        .replace(/type=[^&]*&?/g, '')
        .replace(/&+$/, '');
      // Drop the leading '#' if nothing remains in the fragment
      const finalHash = cleanHash === '#' || cleanHash === '' ? '' : cleanHash;
      window.history.replaceState({}, document.title, window.location.pathname + cleanSearch + finalHash);
    } catch {
      // ignore history errors
    }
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

    const establishRecoverySession = async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) {
          setMode('error');
          setError('Password reset requires Supabase Authentication to be configured in your environment.');
          return;
        }

        const tokens = await readRecoveryTokens();
        if (!tokens) {
          setMode('error');
          setError('No recovery token was found in this link. Make sure you opened the full recovery link.');
          return;
        }

        const { data, error: setSessionError } = await supabase.auth.setSession({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });

        if (setSessionError || !data?.session) {
          let message = 'Invalid or expired recovery link.';
          if (setSessionError?.message?.includes?.('expired')) {
            message = 'This recovery link has expired. Please request a new one.';
          } else if (setSessionError?.message?.includes?.('invalid') || setSessionError?.message?.includes?.('already')) {
            message = 'This recovery link is invalid or has already been used.';
          }
          setMode('error');
          setError(message);
          return;
        }

        // Successfully established the recovery session. Strip the tokens from the URL.
        stripRecoveryTokensFromUrl();

        if (data.user) {
          setEmail(data.user.email || '');
        }

        setMode('enter');
      } catch (err) {
        if (mounted) {
          setMode('error');
          setError('Could not establish the recovery session. Please check your connection and try again.');
        }
      }
    };

    establishRecoverySession();
    return () => {
      mounted = false;
    };
  }, []);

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
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        setError('Password reset requires Supabase Authentication to be configured.');
        toast('error', 'Password update failed', 'Supabase is not configured.');
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });

      if (updateError) {
        const msg = updateError.message || 'Password update failed.';
        setError(msg);
        toast('error', 'Password update failed', msg);
        return;
      }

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
              Enter a new password for your account. It must be at least 8 characters.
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
              Your password has been changed. You can now sign in with your new password.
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
