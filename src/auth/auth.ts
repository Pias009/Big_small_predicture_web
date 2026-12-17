/**
 * Device-local accounts: register / log in with a phone number or email and a password.
 *
 * Accounts live in this browser's localStorage and passwords are stored only as salted hashes
 * (PBKDF2 when WebCrypto is available). This keeps sign-in working on a static host such as
 * Vercel, but it is not a substitute for a real auth backend: accounts don't follow a player to
 * another device, and anyone with access to the device's storage can see them.
 */

export type LoginMethod = 'phone' | 'email';

export interface Account {
  id: string;
  username: string;
  method: LoginMethod;
  phone?: string; // E.164-ish, e.g. +8801625574454
  email?: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
  lastLoginAt?: string;
  referral?: AccountReferral;
}

/** This account's link to the shared referral service (api/referral.ts). */
export interface AccountReferral {
  /** Proves to the service that requests for this account come from its owner. */
  secret: string;
  /** Invite code used at sign-up, sent with the first join. */
  invitedWith?: string;
  /** Set once the service has registered the account. */
  joined?: boolean;
  /** This account's own invite code. */
  code?: string;
}

export interface Session {
  userId: string;
  username: string;
  identifier: string;
  createdAt: string;
}

const ACCOUNTS_KEY = 'apex_accounts';
const SESSION_KEY = 'apex_session';
const LAST_ID_KEY = 'apex_last_identifier';

const safe = {
  get(store: Storage | undefined, key: string): string | null {
    try {
      return store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set(store: Storage | undefined, key: string, value: string) {
    try {
      store?.setItem(key, value);
    } catch {
      /* storage blocked */
    }
  },
  remove(store: Storage | undefined, key: string) {
    try {
      store?.removeItem(key);
    } catch {
      /* storage blocked */
    }
  },
};
const local = typeof localStorage !== 'undefined' ? localStorage : undefined;
const sessionStore = typeof sessionStorage !== 'undefined' ? sessionStorage : undefined;

const readAccounts = (): Account[] => {
  try {
    return JSON.parse(safe.get(local, ACCOUNTS_KEY) || '[]');
  } catch {
    return [];
  }
};
const writeAccounts = (accounts: Account[]) => safe.set(local, ACCOUNTS_KEY, JSON.stringify(accounts));

const toHex = (buf: ArrayBuffer | Uint8Array) =>
  Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const randomBytes = (n: number) => {
  const out = new Uint8Array(n);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(out);
  else for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
};

/** PBKDF2-SHA256 in secure contexts; a salted FNV fallback on plain-http LAN addresses. */
const hashPassword = async (password: string, salt: string): Promise<string> => {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const key = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 120_000 },
      key,
      256
    );
    return 'pbkdf2:' + toHex(bits);
  }
  let h = 0x811c9dc5;
  const input = salt + ':' + password;
  for (let round = 0; round < 2000; round++) {
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i) + round;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return 'fnv:' + h.toString(16);
};

export const normalizePhone = (countryCode: string, phone: string) =>
  `${countryCode}${phone.replace(/\D/g, '').replace(/^0+/, '')}`;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

const findAccount = (method: LoginMethod, identifier: string) =>
  readAccounts().find((a) => (method === 'phone' ? a.phone === identifier : a.email === identifier));

export const validate = {
  phone: (digits: string) => (/^\d{6,15}$/.test(digits.replace(/\D/g, '')) ? null : 'Enter a valid phone number'),
  email: (email: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? null : 'Enter a valid email address'),
  password: (pw: string) =>
    pw.length < 6 ? 'Password must be at least 6 characters' : pw.length > 64 ? 'Password is too long' : null,
};

export type AuthResult =
  | { ok: true; session: Session; field?: undefined; message?: undefined }
  | { ok: false; session?: undefined; field?: string; message: string };

const startSession = (account: Account, remember: boolean): Session => {
  const session: Session = {
    userId: account.id,
    username: account.username,
    identifier: account.phone ?? account.email ?? '',
    createdAt: new Date().toISOString(),
  };
  safe.remove(local, SESSION_KEY);
  safe.remove(sessionStore, SESSION_KEY);
  safe.set(remember ? local : sessionStore, SESSION_KEY, JSON.stringify(session));
  return session;
};

export const register = async (input: {
  method: LoginMethod;
  countryCode: string;
  phone: string;
  email: string;
  password: string;
  inviteCode?: string;
}): Promise<AuthResult> => {
  const idErr = input.method === 'phone' ? validate.phone(input.phone) : validate.email(input.email);
  if (idErr) return { ok: false, field: input.method, message: idErr };
  const pwErr = validate.password(input.password);
  if (pwErr) return { ok: false, field: 'password', message: pwErr };

  const identifier = input.method === 'phone' ? normalizePhone(input.countryCode, input.phone) : normalizeEmail(input.email);
  if (findAccount(input.method, identifier)) {
    return { ok: false, field: input.method, message: `An account with this ${input.method} already exists` };
  }
  try {
    const chk = await fetch('/api/users?action=check-identifier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: input.method, identifier }),
    });
    if (chk.ok) {
      const data = (await chk.json()) as { exists?: boolean };
      if (data.exists) {
        return { ok: false, field: input.method, message: `An account with this ${input.method} already exists` };
      }
    }
  } catch {
    /* offline / static fallback */
  }

  const salt = toHex(randomBytes(16));
  const tail = identifier.replace(/\D/g, '').slice(-4) || identifier.split('@')[0].slice(0, 8);
  const account: Account = {
    id: 'acct-' + toHex(randomBytes(8)),
    username: input.method === 'phone' ? `Member${tail}` : identifier.split('@')[0].slice(0, 16),
    method: input.method,
    ...(input.method === 'phone' ? { phone: identifier } : { email: identifier }),
    salt,
    passwordHash: await hashPassword(input.password, salt),
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
    referral: { secret: toHex(randomBytes(24)), invitedWith: input.inviteCode?.trim().toUpperCase() || undefined },
  };
  writeAccounts([...readAccounts(), account]);
  safe.set(local, LAST_ID_KEY, JSON.stringify({ method: input.method, countryCode: input.countryCode, value: input.method === 'phone' ? input.phone : identifier }));
  return { ok: true, session: startSession(account, true) };
};

export const login = async (input: {
  method: LoginMethod;
  countryCode: string;
  phone: string;
  email: string;
  password: string;
  remember: boolean;
}): Promise<AuthResult> => {
  const idErr = input.method === 'phone' ? validate.phone(input.phone) : validate.email(input.email);
  if (idErr) return { ok: false, field: input.method, message: idErr };
  if (!input.password) return { ok: false, field: 'password', message: 'Enter your password' };

  const identifier = input.method === 'phone' ? normalizePhone(input.countryCode, input.phone) : normalizeEmail(input.email);
  let account = findAccount(input.method, identifier);
  const fail: AuthResult = { ok: false, message: 'Incorrect account or password' };
  const localOk = account ? (await hashPassword(input.password, account.salt)) === account.passwordHash : false;

  if (!localOk) {
    try {
      const res = await fetch('/api/users?action=player-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: input.method, identifier, password: input.password }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        return res.status === 403 && errData.error ? { ok: false, message: errData.error } : fail;
      }
      const srv = (await res.json()) as {
        userId: string;
        username: string;
        method: LoginMethod;
        phone?: string;
        email?: string;
        secret: string;
        code?: string;
        createdAt: string;
      };
      const salt = toHex(randomBytes(16));
      const synced: Account = {
        id: srv.userId,
        username: srv.username,
        method: srv.method,
        ...(srv.phone ? { phone: srv.phone } : {}),
        ...(srv.email ? { email: srv.email } : {}),
        salt,
        passwordHash: await hashPassword(input.password, salt),
        createdAt: srv.createdAt || new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
        referral: { secret: srv.secret, joined: true, code: srv.code },
      };
      const existing = readAccounts().filter((a) => a.id !== synced.id);
      writeAccounts([...existing, synced]);
      account = synced;
    } catch {
      return fail;
    }
  } else if (account) {
    account.lastLoginAt = new Date().toISOString();
    writeAccounts(readAccounts().map((a) => (a.id === account!.id ? account! : a)));
  }

  if (!account) return fail;
  if (input.remember) {
    safe.set(local, LAST_ID_KEY, JSON.stringify({ method: input.method, countryCode: input.countryCode, value: input.method === 'phone' ? input.phone : identifier }));
  } else {
    safe.remove(local, LAST_ID_KEY);
  }
  return { ok: true, session: startSession(account, input.remember) };
};

export const getSession = (): Session | null => {
  const raw = safe.get(local, SESSION_KEY) ?? safe.get(sessionStore, SESSION_KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Session;
    return readAccounts().some((a) => a.id === s.userId) ? s : null;
  } catch {
    return null;
  }
};

export const getAccount = (userId: string) => readAccounts().find((a) => a.id === userId) ?? null;

/** The account's referral link, created on first use for accounts made before referrals existed. */
export const getAccountReferral = (userId: string): AccountReferral | null => {
  const account = getAccount(userId);
  if (!account) return null;
  if (!account.referral) updateAccountReferral(userId, { secret: toHex(randomBytes(24)) });
  return getAccount(userId)?.referral ?? null;
};

export const updateAccountReferral = (userId: string, patch: Partial<AccountReferral>) =>
  writeAccounts(readAccounts().map((a) => (a.id === userId ? { ...a, referral: { ...a.referral, ...patch } as AccountReferral } : a)));

/** Phone or email with the middle hidden, e.g. +88016****454 or ab***@gmail.com. */
export const maskedContact = (account: Account) => {
  if (account.phone) return account.phone.length > 7 ? `${account.phone.slice(0, 6)}****${account.phone.slice(-3)}` : account.phone;
  const [name, domain] = (account.email ?? '').split('@');
  return name ? `${name.slice(0, 2)}***@${domain}` : '';
};

export const logout = () => {
  safe.remove(local, SESSION_KEY);
  safe.remove(sessionStore, SESSION_KEY);
};

/** Identifier remembered from the last "Remember me" sign-in, to prefill the form. */
export const getRememberedIdentifier = (): { method: LoginMethod; countryCode: string; value: string } | null => {
  try {
    return JSON.parse(safe.get(local, LAST_ID_KEY) || 'null');
  } catch {
    return null;
  }
};
