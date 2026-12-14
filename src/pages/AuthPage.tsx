import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronDown, Eye, EyeOff, Globe, Lock, Mail, Smartphone, ShieldCheck, Gift } from 'lucide-react';
import { AppBar } from '../ui/Bars';
import { getRememberedIdentifier, login, register, type LoginMethod, type Session } from '../auth/auth';
import { referralApi, ReferralError } from '../referral/client';
import { money } from '../ui/format';

interface AuthPageProps {
  mode: 'login' | 'register';
  onSwitchMode: (mode: 'login' | 'register') => void;
  onBack: () => void;
  onAuthed: (session: Session, isNew: boolean) => void;
  onForgot: () => void;
  /** Code from an invite link, prefilled on the register form. */
  initialInvite?: string;
}

const COUNTRY_CODES = [
  { code: '+880', label: 'BD' },
  { code: '+91', label: 'IN' },
  { code: '+92', label: 'PK' },
  { code: '+977', label: 'NP' },
  { code: '+94', label: 'LK' },
  { code: '+971', label: 'AE' },
  { code: '+966', label: 'SA' },
  { code: '+44', label: 'UK' },
  { code: '+1', label: 'US' },
];

const Field: React.FC<{ icon: React.ReactNode; label: string; htmlFor: string; error?: string; children: React.ReactNode }> = ({
  icon,
  label,
  htmlFor,
  error,
  children,
}) => (
  <div>
    <label htmlFor={htmlFor} className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-ink">
      <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-100 text-brand-600">{icon}</span>
      {label}
    </label>
    {children}
    {error && (
      <p role="alert" className="mt-1.5 text-sm font-medium text-red-400">
        {error}
      </p>
    )}
  </div>
);

const inputCls =
  'h-12 w-full rounded-2xl border-2 border-transparent bg-card px-4 text-base text-ink shadow-sm outline-none transition-colors placeholder:text-ink-mute/70 focus:border-brand-400';

export const AuthPage: React.FC<AuthPageProps> = ({ mode, onSwitchMode, onBack, onAuthed, onForgot, initialInvite = '' }) => {
  const remembered = getRememberedIdentifier();
  const [method, setMethod] = useState<LoginMethod>(remembered?.method ?? 'phone');
  const [countryCode, setCountryCode] = useState(remembered?.countryCode ?? '+880');
  const [phone, setPhone] = useState(remembered?.method === 'phone' ? remembered.value : '');
  const [email, setEmail] = useState(remembered?.method === 'email' ? remembered.value : '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [invite, setInvite] = useState(initialInvite);
  const [inviter, setInviter] = useState<{ name: string; welcome: number; minDeposit: number } | null>(null);
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(true);
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialInvite) setInvite(initialInvite);
  }, [initialInvite]);

  const isRegister = mode === 'register';

  // Look the invite code up as it's typed, to show whose it is
  useEffect(() => {
    setInviter(null);
    setErrors(({ invite: _, ...rest }) => rest);
    if (!isRegister || invite.length < 4) return;
    let stale = false;
    const t = setTimeout(() => {
      referralApi
        .check(invite)
        .then(
          (r) =>
            !stale &&
            setInviter({
              name: r.inviter,
              welcome: r.config?.refereeBonus ?? r.bonuses.welcome ?? 50,
              minDeposit: r.config?.minDepositForBonus ?? 0,
            })
        )
        .catch((err) => !stale && err instanceof ReferralError && err.status === 404 && setErrors((e) => ({ ...e, invite: 'Invite code not found' })));
    }, 400);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [invite, isRegister]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    if (isRegister) {
      if (password !== confirm) return setErrors({ confirm: 'Passwords do not match' });
      if (!agree) return setErrors({ agree: 'Please accept the privacy agreement to continue' });
    }
    setBusy(true);
    let inviteCode: string | undefined;
    if (isRegister && invite) {
      try {
        inviteCode = (await referralApi.check(invite)).code;
      } catch (err) {
        if (err instanceof ReferralError && err.status === 404) {
          setBusy(false);
          return setErrors({ invite: 'Invite code not found' });
        }
        // Service unreachable: sign up anyway and keep the code; the app links the accounts and
        // pays the bonuses once the referral service answers (an invalid code is dropped then)
        inviteCode = invite;
      }
    }
    const result = isRegister
      ? await register({ method, countryCode, phone, email, password, inviteCode })
      : await login({ method, countryCode, phone, email, password, remember });
    setBusy(false);
    if (result.ok) {
      onAuthed(result.session, isRegister);
    } else {
      setErrors({ [result.field ?? 'form']: result.message });
    }
  };

  return (
    <div className="min-h-screen bg-page">
      <AppBar
        onBack={onBack}
        right={
          <span className="mr-2 inline-flex items-center gap-1 rounded-full bg-white/25 px-2.5 py-1 text-sm font-bold text-white">
            <Globe className="h-4 w-4" /> EN
          </span>
        }
      />
      <div className="brand-bar relative overflow-hidden px-5 pb-7 pt-2 text-white">
        <span className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/15" />
        <span className="absolute right-16 top-16 h-16 w-16 rounded-full bg-white/10" />
        <h1 className="relative font-display text-2xl font-black [text-shadow:0_2px_0_rgb(60_0_80/0.35)]">
          {isRegister ? 'Register' : 'Log in'}
        </h1>
        <p className="relative mt-1 text-sm font-medium text-white/95 [text-shadow:0_1px_0_rgb(60_0_80/0.35)]">
          {isRegister
            ? 'Create an account with your phone number or email'
            : 'Please log in with your phone number or email'}
          <br />
          {isRegister ? 'It only takes a few seconds' : 'Forgot your password? Contact customer service'}
        </p>
      </div>

      {/* Method tabs */}
      <div role="tablist" className="grid grid-cols-2 border-b border-line bg-page">
        {(
          [
            ['phone', 'Phone number', Smartphone],
            ['email', 'Email', Mail],
          ] as const
        ).map(([id, label, Icon]) => {
          const on = method === id;
          return (
            <button
              key={id}
              role="tab"
              aria-selected={on}
              onClick={() => {
                setMethod(id);
                setErrors({});
              }}
              className="relative flex flex-col items-center gap-1 py-3"
            >
              <Icon className={`h-7 w-7 ${on ? 'text-brand-400 drop-shadow-[0_0_8px_rgb(255_92_184/0.8)]' : 'text-ink-mute'}`} strokeWidth={2} />
              <span className={`text-base font-bold ${on ? 'text-brand-600' : 'text-ink-mute'}`}>{label}</span>
              {on && <motion.span layoutId="auth-tab" className="absolute inset-x-6 bottom-0 h-[3px] rounded-full bg-gradient-to-r from-[#8b3dff] to-[#e0218a] shadow-[0_0_10px_rgb(224_33_138/0.9)]" />}
            </button>
          );
        })}
      </div>

      <form onSubmit={submit} noValidate className="space-y-5 px-5 pb-10 pt-6">
        {method === 'phone' ? (
          <Field icon={<Smartphone className="h-4 w-4" />} label="Phone number" htmlFor="auth-phone" error={errors.phone}>
            <div className="flex gap-2">
              <div className="relative w-[34%] shrink-0">
                <select
                  aria-label="Country code"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className={`${inputCls} appearance-none pr-8 text-ink-soft`}
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} {c.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-mute" />
              </div>
              <input
                id="auth-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="Phone number"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d\s]/g, ''))}
                className={inputCls}
              />
            </div>
          </Field>
        ) : (
          <Field icon={<Mail className="h-4 w-4" />} label="Email" htmlFor="auth-email" error={errors.email}>
            <input
              id="auth-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
            />
          </Field>
        )}

        <Field icon={<Lock className="h-4 w-4" />} label={isRegister ? 'Set password' : 'Password'} htmlFor="auth-password" error={errors.password}>
          <div className="relative">
            <input
              id="auth-password"
              type={showPw ? 'text' : 'password'}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              placeholder={isRegister ? 'At least 6 characters' : 'Password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`${inputCls} pr-14`}
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? 'Hide password' : 'Show password'}
              className="absolute right-1.5 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full text-ink-mute hover:bg-page"
            >
              {showPw ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
            </button>
          </div>
        </Field>

        {isRegister && (
          <>
            <Field icon={<ShieldCheck className="h-4 w-4" />} label="Confirm password" htmlFor="auth-confirm" error={errors.confirm}>
              <input
                id="auth-confirm"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Repeat your password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field icon={<Gift className="h-4 w-4" />} label="Invite code (optional)" htmlFor="auth-invite" error={errors.invite}>
              <input
                id="auth-invite"
                placeholder="Invite code"
                value={invite}
                onChange={(e) => setInvite(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 12))}
                autoCapitalize="characters"
                className={`${inputCls} font-semibold uppercase tracking-widest`}
              />
              {inviter && (
                <p className="mt-1.5 text-sm font-medium text-green-400">
                  Invited by {inviter.name} · Get a {money(inviter.welcome, 0)} bonus on your first deposit
                  {inviter.minDeposit > 0 ? ` of ${money(inviter.minDeposit, 0)} or more` : ''}!
                </p>
              )}
            </Field>
          </>
        )}

        <div className="flex items-center justify-between">
          <label className="flex cursor-pointer items-center gap-2.5 text-[15px] text-ink-soft">
            <input
              type="checkbox"
              checked={isRegister ? agree : remember}
              onChange={(e) => (isRegister ? setAgree(e.target.checked) : setRemember(e.target.checked))}
              className="peer sr-only"
            />
            <span className="grid h-6 w-6 place-items-center rounded-full border-2 border-brand-400 text-white transition-colors peer-checked:border-brand-500 peer-checked:bg-brand-500 peer-focus-visible:ring-2 peer-focus-visible:ring-violet-500">
              <Check className="h-4 w-4" strokeWidth={3.5} />
            </span>
            {isRegister ? 'I agree to the privacy agreement' : 'Remember me'}
          </label>
          {!isRegister && (
            <button type="button" onClick={onForgot} className="text-[15px] font-semibold text-brand-600 hover:underline">
              Forgot password?
            </button>
          )}
        </div>
        {errors.agree && (
          <p role="alert" className="-mt-3 text-sm font-medium text-red-400">
            {errors.agree}
          </p>
        )}
        {errors.form && (
          <p role="alert" className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-400">
            {errors.form}
          </p>
        )}

        <div className="space-y-3 pt-2">
          <button
            type="submit"
            disabled={busy}
            className="btn-brand shine h-12 w-full rounded-full font-display text-lg font-extrabold tracking-wide transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Please wait…' : isRegister ? 'Register' : 'Log in'}
          </button>
          <button
            type="button"
            onClick={() => {
              setErrors({});
              onSwitchMode(isRegister ? 'login' : 'register');
            }}
            className="h-12 w-full rounded-full border-2 border-brand-400 font-display text-lg font-extrabold tracking-wide text-brand-600 transition-colors hover:bg-brand-50"
          >
            {isRegister ? 'I have an account · Log in' : 'Register'}
          </button>
        </div>

        <p className="text-center text-xs text-ink-mute">
          Accounts are saved on this device. 18+ only · Play responsibly.
        </p>
      </form>
    </div>
  );
};
