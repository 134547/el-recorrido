import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  LogIn,
  Loader2,
  Eye,
  EyeOff,
  Lock,
  User as UserIcon,
  KeyRound,
} from 'lucide-react';
import { WAYANAD_ASSETS } from '../lib/files.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface SplashScreenProps {
  onOpenPublicGallery: () => void;
  guestGalleryEnabled: boolean;
}

type AuthTab = 'login' | 'setup';

export function SplashScreen({ onOpenPublicGallery }: SplashScreenProps) {
  const { login, setupAdmin, adminUsername, adminClaimed, authError } = useAuth();
  const [mode, setMode] = useState<AuthTab>('login');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  // Login fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // One-time Admin setup fields
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');
  const [adminDisplayName, setAdminDisplayName] = useState('Dilshad');

  useEffect(() => {
    if (!adminClaimed) {
      setMode('setup');
    } else if (mode === 'setup') {
      setMode('login');
    }
  }, [adminClaimed, mode]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!username.trim() || !password) {
      setLocalError('Enter your username and password.');
      return;
    }
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (adminPassword.length < 6) {
      setLocalError('Choose a password with at least 6 characters.');
      return;
    }
    if (adminPassword !== adminPasswordConfirm) {
      setLocalError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await setupAdmin(adminPassword, adminDisplayName.trim() || 'Dilshad');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Super Admin setup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || authError;

  return (
    <div className="min-h-screen bg-slate-950 text-white relative overflow-hidden flex flex-col">
      {/* Subtle static Wayanad backdrop */}
      <img
        src={WAYANAD_ASSETS.heroSplash}
        alt="Wayanad hills"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-center opacity-35"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/85 to-slate-950/95" />

      {/* Minimal top bar */}
      <header className="relative z-10 w-full max-w-[1440px] mx-auto px-3 sm:px-6 py-2.5 sm:py-4 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenPublicGallery}
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] sm:text-xs font-medium backdrop-blur-sm transition-colors"
          aria-label="Back"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
        <PWAInstallButton variant="hero" />
      </header>

      {/* Responsive centered login box */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 pb-10">
        <div className="w-full max-w-[340px] sm:max-w-[400px] rounded-2xl bg-slate-900/90 backdrop-blur-xl border border-white/15 p-5 sm:p-6 shadow-2xl space-y-4">
          {/* Small Logo + Title */}
          <div className="flex flex-col items-center text-center gap-2">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-white p-1 shadow-md overflow-hidden">
              <img src="/afnan-logo.png" alt="Afnan Friends" className="w-full h-full object-contain" />
            </div>
            <div>
              <h1 className="font-display font-bold text-lg sm:text-xl leading-tight">Afnan Friends</h1>
              <p className="text-[11px] sm:text-xs text-slate-400">Member &amp; Admin Login</p>
            </div>
          </div>

          {/* Show Admin Setup toggle only before Super Admin is claimed */}
          {!adminClaimed && (
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-950/70">
              <button
                type="button"
                onClick={() => {
                  setMode('setup');
                  setLocalError(null);
                }}
                className={`py-1 rounded-md text-[10px] font-semibold transition-colors flex items-center justify-center gap-1 ${
                  mode === 'setup' ? 'bg-amber-500 text-slate-950' : 'text-amber-300'
                }`}
              >
                <KeyRound className="w-3 h-3" />
                Setup
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setLocalError(null);
                }}
                className={`py-1 rounded-md text-[10px] font-semibold transition-colors flex items-center justify-center gap-1 ${
                  mode === 'login' ? 'bg-emerald-500 text-white' : 'text-slate-300'
                }`}
              >
                <LogIn className="w-3 h-3" />
                Login
              </button>
            </div>
          )}

          {displayError && (
            <div className="px-2.5 py-1.5 rounded-lg bg-red-500/20 border border-red-400/40 text-[10px] text-red-100 leading-snug">
              {displayError}
            </div>
          )}

          {/* ONE-TIME SUPER ADMIN SETUP */}
          {mode === 'setup' && !adminClaimed && (
            <form onSubmit={handleSetupAdmin} className="space-y-2">
              <div className="relative">
                <UserIcon className="w-3.5 h-3.5 text-emerald-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={adminUsername}
                  readOnly
                  className="w-full pl-8 pr-2.5 py-2 rounded-lg bg-slate-950/60 border border-emerald-500/40 text-xs font-semibold text-emerald-200 cursor-default"
                />
              </div>
              <input
                type="text"
                value={adminDisplayName}
                onChange={(e) => setAdminDisplayName(e.target.value)}
                placeholder="Display Name"
                className="w-full px-2.5 py-2 rounded-lg bg-slate-950/60 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="New password (min 6)"
                  autoComplete="new-password"
                  required
                  className="w-full pl-8 pr-8 py-2 rounded-lg bg-slate-950/60 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label="Toggle password"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={adminPasswordConfirm}
                  onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                  placeholder="Confirm password"
                  autoComplete="new-password"
                  required
                  className="w-full pl-8 pr-2.5 py-2 rounded-lg bg-slate-950/60 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                Activate Admin
              </button>
            </form>
          )}

          {/* COMPACT LOGIN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-2">
              <div className="relative">
                <UserIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username"
                  autoComplete="username"
                  autoCapitalize="none"
                  required
                  className="w-full pl-8 pr-2.5 py-2 rounded-lg bg-slate-950/70 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>

              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  autoComplete="current-password"
                  required
                  className="w-full pl-8 pr-8 py-2 rounded-lg bg-slate-950/70 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label="Toggle password"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                Login
              </button>
            </form>
          )}

          <div className="text-center pt-0.5">
            <button
              type="button"
              onClick={onOpenPublicGallery}
              className="text-[10px] text-slate-400 hover:text-emerald-300 underline-offset-2 hover:underline"
            >
              Continue without login
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
