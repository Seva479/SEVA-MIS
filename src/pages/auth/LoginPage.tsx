import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Smartphone,
  Sprout,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { GoogleSignInButton } from '../../components/ui/GoogleSignInButton';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';

export const LoginPage: React.FC = () => {
  const {
    signInWithGoogle,
    signInWithPassword,
    requestPasswordReset,
    confirmPasswordReset,
    signingIn,
    error,
    clearError,
  } = useAuth();

  const [loginMethod, setLoginMethod] = useState<'email' | 'mobile'>('email');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot / Reset Password Modal
  const [resetOpen, setResetOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm' | 'done'>('request');
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetConfirmPwd, setResetConfirmPwd] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) return;
    try {
      await signInWithPassword(loginMethod, identifier, password);
    } catch {
      // error is displayed from AuthContext
    }
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetBusy(true);
    setResetError(null);
    try {
      const msg = await requestPasswordReset(resetIdentifier);
      setResetMessage(msg);
      setResetStep('confirm');
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Unable to submit reset request.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetBusy(true);
    setResetError(null);
    try {
      await confirmPasswordReset(resetIdentifier, resetToken, resetNewPwd, resetConfirmPwd);
      setResetStep('done');
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAF8] flex flex-col text-slate-900">
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-6 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-6 lg:px-10 h-16">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Sprout className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            SEVA MIS
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600">
          <a href="#impact" className="hover:text-emerald-800 transition whitespace-nowrap shrink-0">
            Donor Impact
          </a>
          <a href="#offline" className="hover:text-emerald-800 transition whitespace-nowrap shrink-0">
            Offline Field PWA
          </a>
          <a href="#drive" className="hover:text-emerald-800 transition whitespace-nowrap shrink-0">
            Google Drive Sync
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-5 sm:px-8 lg:px-12 py-10 lg:py-14">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left: Clean Editorial Impact Showcase */}
          <div id="impact" className="lg:col-span-7 space-y-7">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
                Multi-Tenant NGO Management Information System
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-950 text-balance leading-[1.12]">
                Transparent field impact for donors, effortless data capture for field teams.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
                Unify beneficiary outreach, field surveys, program outcomes, and donor reporting across every social sector—from education, healthcare, and community welfare to livelihoods and environment—backed by isolated PostgreSQL storage, offline-first mobile forms, and automated per-NGO Google Drive backups.
              </p>
            </div>

            {/* Editorial Full-Bleed Landscape Photography */}
            <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-emerald-950 aspect-[16/9]">
              <img
                src="/src/assets/images/donor_impact_hero_1796290598708.jpg"
                alt="Rural community landscape representing grassroots NGO development programs"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-5 sm:p-6 text-white">
                <div className="text-xs font-medium text-emerald-200">
                  SEVA MIS · Live Multi-Tenant Impact Reporting
                </div>
                <div className="mt-1 text-base sm:text-lg font-semibold leading-snug max-w-lg">
                  Track beneficiaries reached, custom form indicators, project progress, and GPS-verified field sites in real time.
                </div>
              </div>
            </div>

            {/* Clean 3-Column Feature Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-1">
              <div id="isolation" className="space-y-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-100">
                  <Database className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">Strict Tenant Isolation</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Shared PostgreSQL database with organization-scoped access for Super Admins, NGO Admins, and Field Staff.
                </p>
              </div>

              <div id="offline" className="space-y-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-800 border border-teal-100">
                  <Smartphone className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">Offline-First Launcher</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Icon-driven mobile PWA that stores GPS, photos, and signatures offline and syncs automatically on signal.
                </p>
              </div>

              <div id="drive" className="space-y-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-800 border border-sky-100">
                  <Cloud className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">Own Google Drive</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Each NGO links its own Google account for automated Excel, form schema, and ZIP archive backups.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Unified Workspace Sign-In Surface (Email + Mobile + Google) */}
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="relative h-28 w-full bg-emerald-900 overflow-hidden">
                <img
                  src="/src/assets/images/field_collection_scene_1796290599739.jpg"
                  alt="Grassroots community field collection programs"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent" />
                <div className="absolute bottom-3 left-6 flex items-center gap-2 text-white">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  <span className="text-xs font-semibold tracking-wide">SEVA MIS · Role-Based Workspace Sign In</span>
                </div>
              </div>

              <div className="p-6 sm:p-7 space-y-5">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    Sign in to SEVA MIS
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Use your registered Email ID or Mobile Number provided by your administrator, or continue with Google.
                  </p>
                </div>

                {/* Method Switcher: Option A (Email) vs Option B (Mobile Number) */}
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('email');
                      setIdentifier('');
                      clearError();
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                      loginMethod === 'email'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Email Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('mobile');
                      setIdentifier('');
                      clearError();
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                      loginMethod === 'mobile'
                        ? 'bg-white text-emerald-800 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Mobile Login
                  </button>
                </div>

                <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                  <div>
                    <label htmlFor="login-identifier" className="block text-xs font-semibold text-slate-700 mb-1">
                      {loginMethod === 'email' ? 'Registered Email ID or Username' : 'Registered Mobile Number'}
                    </label>
                    <div className="relative">
                      {loginMethod === 'email' ? (
                        <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      ) : (
                        <Phone className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      )}
                      <input
                        id="login-identifier"
                        type={loginMethod === 'email' ? 'text' : 'tel'}
                        required
                        autoComplete={loginMethod === 'email' ? 'username' : 'tel'}
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder={
                          loginMethod === 'email'
                            ? 'ngo.admin@organization.org'
                            : '+91 9876543210 or 10-digit mobile'
                        }
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetOpen(true);
                          setResetStep('request');
                          setResetIdentifier(identifier);
                          setResetError(null);
                          setResetMessage(null);
                        }}
                        className="text-xs font-medium text-emerald-800 hover:underline"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-10 py-2.5 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-2.5 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full min-h-[46px] rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 transition disabled:opacity-50"
                  >
                    {signingIn
                      ? 'Signing in...'
                      : loginMethod === 'email'
                        ? 'Sign In with Email'
                        : 'Sign In with Mobile Number'}
                  </button>
                </form>

                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 leading-relaxed">
                    {error}
                  </div>
                )}

                <div className="relative py-1">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
                    <span className="bg-white px-3 text-slate-400 font-semibold">or</span>
                  </div>
                </div>

                <GoogleSignInButton
                  onClick={signInWithGoogle}
                  loading={signingIn}
                  label="Continue with Google"
                  className="w-full min-h-[46px] rounded-xl py-2.5"
                />

                <p className="text-[11px] text-slate-500 leading-relaxed text-center">
                  NGO accounts are provisioned exclusively by the Super Admin. Staff &amp; Field Staff accounts are managed by your NGO Admin.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Password Reset Request & Confirmation Modal */}
      {resetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-emerald-700" />
                <h3 className="text-base font-bold text-slate-900">Reset Account Password</h3>
              </div>
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {resetError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {resetError}
              </div>
            )}

            {resetStep === 'request' && (
              <form onSubmit={handleResetRequest} className="space-y-3.5 text-sm">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter your registered Email ID or Mobile Number to log a secure password reset request. Your NGO Admin or Super Admin can also reset your credentials immediately.
                </p>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email ID or Mobile Number
                  </label>
                  <input
                    required
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    placeholder="name@ngo.org or +919876543210"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetStep('confirm')}
                    className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    I Have a Reset Code
                  </button>
                  <button
                    type="submit"
                    disabled={resetBusy}
                    className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {resetBusy ? 'Submitting...' : 'Request Reset'}
                  </button>
                </div>
              </form>
            )}

            {resetStep === 'confirm' && (
              <form onSubmit={handleResetConfirm} className="space-y-3.5 text-sm">
                {resetMessage && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 leading-relaxed">
                    {resetMessage}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Registered Email or Mobile
                  </label>
                  <input
                    required
                    value={resetIdentifier}
                    onChange={(e) => setResetIdentifier(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    One-Time Reset Code
                  </label>
                  <input
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Enter 10-character code"
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
                    <input
                      type="password"
                      required
                      value={resetNewPwd}
                      onChange={(e) => setResetNewPwd(e.target.value)}
                      placeholder="Min 8 chars, Aa1!"
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm Password</label>
                    <input
                      type="password"
                      required
                      value={resetConfirmPwd}
                      onChange={(e) => setResetConfirmPwd(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetOpen(false)}
                    className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={resetBusy}
                    className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {resetBusy ? 'Resetting...' : 'Update Password'}
                  </button>
                </div>
              </form>
            )}

            {resetStep === 'done' && (
              <div className="text-center space-y-3 py-2">
                <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-700" />
                <div className="text-sm font-bold text-slate-900">Password Updated Successfully</div>
                <p className="text-xs text-slate-600">
                  You can now sign in with your new password. All prior sessions have been signed out for safety.
                </p>
                <button
                  type="button"
                  onClick={() => setResetOpen(false)}
                  className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  Back to Sign In
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
