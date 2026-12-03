import React, { useState } from 'react';
import { Cloud, Database, ShieldCheck, Smartphone, Sprout } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { GoogleSignInButton } from '../../components/ui/GoogleSignInButton';
import { PWAInstallButton } from '../../components/pwa/PWAInstallButton';

export const LoginPage: React.FC = () => {
  const { signInWithGoogle, signingIn, error } = useAuth();
  const [totpEnabledPreview, setTotpEnabledPreview] = useState(false);

  return (
    <div className="min-h-screen bg-[#F8FAF8] flex flex-col text-slate-900">
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-6 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-6 lg:px-10 h-16">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Sprout className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            SevaMIS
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
                Unify farmer livelihoods, crop production, and geo-verified surveys across every NGO program—backed by isolated PostgreSQL storage, offline-first mobile forms, and automated per-NGO Google Drive backups.
              </p>
            </div>

            {/* Editorial Full-Bleed Landscape Photography */}
            <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-emerald-950 aspect-[16/9]">
              <img
                src="/src/assets/images/donor_impact_hero_1796290598708.jpg"
                alt="Terraced smallholder farmlands and native agroforestry saplings at golden hour"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-5 sm:p-6 text-white">
                <div className="text-xs font-medium text-emerald-200">
                  Live Multi-Tenant Impact Reporting
                </div>
                <div className="mt-1 text-base sm:text-lg font-semibold leading-snug max-w-lg">
                  Track farmers reached, harvest yields by crop, household revenue, and GPS-verified plots in real time.
                </div>
              </div>
            </div>

            {/* Clean 3-Column Feature Strip (Flat Surface, Zero Clutter) */}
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

          {/* Right: Clean Workspace Sign-In Surface */}
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              {/* Warm agricultural visual header */}
              <div className="relative h-32 w-full bg-emerald-900 overflow-hidden">
                <img
                  src="/src/assets/images/field_collection_scene_1796290599739.jpg"
                  alt="Freshly harvested organic millet, grains, and pulses in woven baskets"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/20 to-transparent" />
                <div className="absolute bottom-3.5 left-6 flex items-center gap-2 text-white">
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                  <span className="text-xs font-semibold tracking-wide">Secure Workspace Sign In</span>
                </div>
              </div>

              <div className="p-6 sm:p-8 space-y-6">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    Access your NGO portal
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                    Sign in with Google to open your donor impact dashboard, icon app launcher, and per-tenant Google Drive sync.
                  </p>
                </div>

                <div className="space-y-4">
                  <GoogleSignInButton
                    onClick={signInWithGoogle}
                    loading={signingIn}
                    label="Continue with Google"
                    className="w-full min-h-[48px] rounded-xl py-3"
                  />

                  <label className="flex items-center gap-2.5 text-xs text-slate-600 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={totpEnabledPreview}
                      onChange={(e) => setTotpEnabledPreview(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    Require TOTP 2FA verification on next admin session
                  </label>

                  {error && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 leading-relaxed">
                      {error}
                    </div>
                  )}
                </div>

                <div className="pt-5 border-t border-slate-100 space-y-2 text-xs text-slate-500">
                  <div className="font-semibold text-slate-700">Available Role Workspaces</div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">NGO Admin</span>
                    <span className="text-right">Donor Dashboard &amp; App Launcher</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">Field Worker</span>
                    <span className="text-right">Offline Mobile App Launcher</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700">Super Admin</span>
                    <span className="text-right">Multi-NGO Console &amp; Switcher</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
