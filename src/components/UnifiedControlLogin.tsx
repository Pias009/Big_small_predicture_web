import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, User } from 'lucide-react';
import { adminAuthApi, type AdminIdentity } from '../admin/adminClient';
import { adminHash } from '../admin/route';
import { agentToken } from '../agent/client';
import { ADMIN_KEY_STORAGE } from '../live/client';
import { Button, inputCls } from '../admin/ui';

interface UnifiedControlLoginProps {
  bannerMessage?: string | null;
  onAdminLogin?: (token: string, admin: AdminIdentity, redirectTo: string) => void;
  onAgentLogin?: (token: string, redirectTo: string) => void;
  onBack?: () => void;
}

/**
 * Shared Control Panel login screen (used on #/portal, the private admin path and #/agent).
 * One login link with ID/email + password that redirects automatically to either
 * the Role-Based Admin Panel (#/<ADMIN_PATH>/<permitted>) or the Agent Control Panel (#/agent).
 */
export const UnifiedControlLogin: React.FC<UnifiedControlLoginProps> = ({
  bannerMessage,
  onAdminLogin,
  onAgentLogin,
  onBack,
}) => {
  const [mode, setMode] = useState<'credentials' | 'masterKey'>('credentials');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [masterKey, setMasterKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await adminAuthApi.login(loginId.trim(), password);
      if (res.accountType === 'admin') {
        agentToken.clear();
        try {
          localStorage.setItem(ADMIN_KEY_STORAGE, res.token);
        } catch {
          /* ignore */
        }
        window.location.hash = adminHash(res.section);
        onAdminLogin?.(res.token, res.admin, adminHash(res.section));
      } else {
        try {
          localStorage.removeItem(ADMIN_KEY_STORAGE);
        } catch {
          /* ignore */
        }
        agentToken.set(res.token);
        window.location.hash = `#${res.redirectTo}`;
        onAgentLogin?.(res.token, res.redirectTo);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  const submitMasterKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await adminAuthApi.unlockKey(masterKey.trim());
      agentToken.clear();
      try {
        localStorage.setItem(ADMIN_KEY_STORAGE, res.token);
      } catch {
        /* ignore */
      }
      window.location.hash = adminHash(res.section);
      onAdminLogin?.(res.token, res.admin, adminHash(res.section));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Master Admin Key');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-950 px-4 py-8 text-slate-100">
      <div className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 font-black text-slate-950">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-white">Control Panel Sign-In</h1>
            <p className="text-xs text-slate-400">Admin Staff &amp; Agents · Auto-redirect by role</p>
          </div>
        </div>

        {bannerMessage && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {bannerMessage}
          </p>
        )}

        <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('credentials');
              setError(null);
            }}
            className={`h-8 rounded-lg transition-colors ${
              mode === 'credentials' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            ID &amp; Password
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('masterKey');
              setError(null);
            }}
            className={`h-8 rounded-lg transition-colors ${
              mode === 'masterKey' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            Master Key
          </button>
        </div>

        {mode === 'credentials' ? (
          <form onSubmit={submitCredentials} className="space-y-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">Login ID or Email</span>
              <span className="relative block">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  required
                  autoFocus
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="Admin ID, agent username or email"
                  className={`${inputCls} pl-9`}
                />
              </span>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">Password</span>
              <span className="relative block">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  required
                  type={showPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className={`${inputCls} pl-9 pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:text-white"
                >
                  {showPw ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
              </span>
            </label>

            {error && (
              <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">
                {error}
              </p>
            )}

            <Button type="submit" variant="primary" busy={busy} className="w-full">
              Sign in &amp; Open Panel
            </Button>
          </form>
        ) : (
          <form onSubmit={submitMasterKey} className="space-y-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-400">Master Admin Key</span>
              <span className="relative block">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  required
                  type="password"
                  autoFocus
                  value={masterKey}
                  onChange={(e) => setMasterKey(e.target.value)}
                  placeholder="Enter ADMIN_KEY"
                  className={`${inputCls} pl-9`}
                />
              </span>
            </label>

            {error && (
              <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">
                {error}
              </p>
            )}

            <Button type="submit" variant="primary" busy={busy} disabled={!masterKey.trim()} className="w-full">
              Unlock Super Admin
            </Button>
          </form>
        )}

        <div className="space-y-2 border-t border-slate-800 pt-3 text-center">
          <p className="text-[11px] text-slate-500">
            Same login link for Admins &amp; Agents. Your ID &amp; password automatically open your assigned panel.
          </p>
          {onBack && (
            <button type="button" onClick={onBack} className="text-xs text-slate-400 hover:text-white">
              ← Back to player site
            </button>
          )}
        </div>
      </div>
    </main>
  );
};
