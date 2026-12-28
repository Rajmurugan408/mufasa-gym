import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2, ArrowLeft, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { InputField, inputClass, SafeImage } from '../components/BrandUI.tsx';

function ForgotPasswordForm() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Enter the email address you used to sign in.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      setSent(true);
      toast('success', 'Recovery email sent', 'If that address is registered, a reset link has been sent.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send recovery email.';
      setError(msg);
      toast('error', 'Recovery failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (sent) {
    return (
      <div className="rounded-2xl bg-[#151518] border border-white/[0.08] p-6 text-center">
        <div className="flex items-center justify-center gap-2 mb-2">
          <Shield className="w-4 h-4 text-emerald-400" />
          <h1 className="font-display text-base font-semibold text-white">Check your inbox</h1>
        </div>
        <p className="text-xs text-[#A1A1AA] leading-relaxed mb-4">
          If an account exists for <span className="text-zinc-300 font-medium">{email}</span>, we sent a password recovery link to that address.
        </p>
        <button
          type="button"
          onClick={() => navigate('/login', { replace: true })}
          className="w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
        >
          Back to Sign In
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <InputField label="Email Address" required>
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="owner@mufsagym.com"
          className={inputClass}
        />
      </InputField>

      {error && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
      >
        {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
        {submitting ? 'Sending...' : 'Send Recovery Link'}
      </button>
    </form>
  );
}

export default function LoginPage() {
  const { admin, authStatus, loading, login, setupOwner } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showResetHelp, setShowResetHelp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (admin) {
    return <Navigate to="/admin" replace />;
  }

  const isSetup = Boolean(authStatus?.needsSetup);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Email and password are required.');
      return;
    }
    if (isSetup && password.length < 8) {
      setError('Choose a password of at least 8 characters.');
      return;
    }
    if (isSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      if (isSetup) {
        await setupOwner(fullName.trim() || 'Gym Owner', email.trim(), password);
        toast('success', 'Owner account created', 'Welcome to MUFSA GYM Admin Dashboard.');
      } else {
        await login(email.trim(), password);
        toast('success', 'Signed in successfully');
      }
      navigate('/admin', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setError(msg);
      toast('error', isSetup ? 'Setup failed' : 'Sign in failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080808] text-white grid grid-cols-1 lg:grid-cols-2">
      {/* Left Visual Column */}
      <div className="relative hidden lg:flex flex-col justify-between p-12 overflow-hidden border-r border-white/[0.08]">
        <SafeImage
          src="/src/assets/images/bodybuilding_athlete_1798220073897.jpg"
          alt="Athlete preparing to lift at MUFSA GYM"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#080808] via-[#080808]/60 to-[#080808]/40" />

        <div className="relative z-10">
          <Link to="/" className="font-display text-xl font-bold tracking-tight text-white">
            MUFSA GYM
          </Link>
        </div>

        <div className="relative z-10 max-w-md">
          <p className="text-sm text-[#A78BFA] font-medium">TRAIN HARD. STAY STRONG.</p>
          <h2 className="font-display text-3xl font-bold tracking-tight text-white mt-2 leading-tight">
            Operations console built for speed and accuracy.
          </h2>
          <p className="text-sm text-zinc-300 mt-3 leading-relaxed">
            Review mobile QR registrations in real time, approve memberships atomically, collect
            payments, track attendance, and export full Excel workbooks.
          </p>
        </div>
      </div>

      {/* Right Auth Column */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-white mb-8 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to gym welcome page
          </Link>

          <div className="mb-8">
            <div className="w-10 h-10 rounded-xl bg-[#8B5CF6]/15 flex items-center justify-center mb-4">
              <Shield className="w-5 h-5 text-[#8B5CF6]" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {loading ? 'Loading...' : isSetup ? 'Create Owner Account' : 'Admin Sign In'}
            </h1>
            <p className="text-sm text-[#A1A1AA] mt-1.5 leading-relaxed">
              {loading
                ? 'Checking administrator configuration.'
                : isSetup
                  ? 'First-time setup: claim the administrator account for MUFSA GYM. Once saved, public setup locks automatically.'
                  : 'Authorized gym administrators only. Sign in to access member records and operations.'}
            </p>
          </div>

          {loading ? (
            <div className="h-56 rounded-xl bg-[#151518] border border-white/[0.08] animate-pulse" />
          ) : (
            <form
              onSubmit={handleSubmit}
              className="space-y-4 rounded-2xl bg-[#151518] border border-white/[0.08] p-6"
            >
              {isSetup && (
                <InputField label="Owner Full Name" required>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Vikram Singh"
                    className={inputClass}
                  />
                </InputField>
              )}

              <InputField label="Email Address" required>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@mufsagym.com"
                  className={inputClass}
                />
              </InputField>

              <InputField label="Password" required>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSetup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isSetup ? 'Minimum 8 characters' : 'Enter password'}
                    className={`${inputClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-[#A1A1AA] hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </InputField>

              {isSetup && (
                <InputField label="Confirm Password" required>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className={inputClass}
                  />
                </InputField>
              )}

              {error && (
                <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors mt-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {isSetup ? 'Claim Admin Account' : 'Sign In to Dashboard'}
              </button>

              {!isSetup && (
                <div className="pt-2 text-center">
                  {authStatus?.mode === 'supabase' ? (
                    <div className="mt-3 rounded-2xl bg-[#151518] border border-white/[0.08] p-5 text-left">
                      <p className="text-xs text-[#A1A1AA] mb-3 leading-relaxed">
                        Enter the email address you use to sign in, and we will send you a link to reset your password.
                      </p>
                      <ForgotPasswordForm />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowResetHelp((v) => !v)}
                      className="text-xs text-[#A78BFA] hover:text-white transition-colors"
                    >
                      Forgot password?
                    </button>
                  )}
                  {!authStatus?.supabaseConfigured && showResetHelp && (
                    <p className="mt-2.5 text-xs text-[#A1A1AA] leading-relaxed bg-[#0D0D10] border border-white/[0.08] rounded-lg p-3 text-left">
                      Set ADMIN_EMAIL and ADMIN_PASSWORD in your environment variables and restart the server to override the administrator password securely.
                    </p>
                  )}
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
