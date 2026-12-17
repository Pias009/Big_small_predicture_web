/**
 * Agent logins, kept on the server: an agent signs in with the email and password the admin set,
 * and can own a domain. Players who sign up on that domain, or with the agent's invite code,
 * belong to the agent (see api/referral.ts), and the agent earns a share of their net losses
 * (see accrueAgent in _users.ts).
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { KV } from './_store.js';

export interface AgentAccount {
  userId: string;
  email: string;
  username: string;
  /** Host name players sign up on, e.g. play.example.com, or '' for none. */
  domain: string;
  salt: string;
  passwordHash: string;
  /** Sessions started before this (ms) are no longer valid. */
  passwordChangedAt: number;
  createdAt: string;
}

export const A = {
  account: (id: string) => `agt:acct:${id}`,
  email: (email: string) => `agt:email:${email}`,
  username: (username: string) => `agt:user:${username}`,
  domain: (domain: string) => `agt:dom:${domain}`,
  session: (tokenHash: string) => `agt:sess:${tokenHash}`,
  failedLogins: (email: string) => `agt:fail:${email}`,
  list: 'agt:list',
};

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
export const MAX_FAILED_LOGINS = 8;
export const FAILED_LOGIN_WINDOW_SECONDS = 60 * 15;

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

export const normEmail = (v: unknown) => {
  const e = String(v ?? '').trim().toLowerCase();
  return e.length <= 120 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e) ? e : '';
};

/** Reduce a typed domain or URL ("https://www.Play.example.com/x") to its host name ("play.example.com"). */
export const normDomain = (v: unknown) => {
  const d = String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  return d.length <= 253 && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) ? d : '';
};

export const passwordProblem = (pw: unknown) =>
  typeof pw !== 'string' || pw.length < 8 ? 'Password must be at least 8 characters' : pw.length > 128 ? 'Password is too long' : null;

const hashPassword = (password: string, salt: string) => scryptSync(password, salt, 64).toString('hex');

export const withPassword = (account: Omit<AgentAccount, 'salt' | 'passwordHash' | 'passwordChangedAt'>, password: string): AgentAccount => {
  const salt = randomBytes(16).toString('hex');
  return { ...account, salt, passwordHash: hashPassword(password, salt), passwordChangedAt: Date.now() };
};

export const checkPassword = (account: AgentAccount, password: string) => {
  const a = Buffer.from(hashPassword(password, account.salt), 'hex');
  const b = Buffer.from(account.passwordHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};

export const getAccount = async (kv: KV, userId: string) => parse<AgentAccount>(await kv.get(A.account(userId)));

export const getAccounts = async (kv: KV, userIds: string[]) =>
  (await kv.mget(userIds.map(A.account))).map((r) => parse<AgentAccount>(r));

export const saveAccount = (kv: KV, account: AgentAccount) => kv.set(A.account(account.userId), JSON.stringify(account));

export const accountByEmail = async (kv: KV, email: string) => {
  const id = email ? await kv.get(A.email(email)) : null;
  return id ? getAccount(kv, id) : null;
};

/** Look up an agent by email OR username (login ID), checking A.list as fallback for older agents. */
export const accountByLogin = async (kv: KV, rawLogin: string) => {
  const clean = String(rawLogin ?? '').trim().toLowerCase();
  if (!clean) return null;
  const byEmail = await kv.get(A.email(clean));
  if (byEmail) return getAccount(kv, byEmail);
  const byUser = await kv.get(A.username(clean));
  if (byUser) return getAccount(kv, byUser);
  const ids = await kv.lrange(A.list);
  const accts = await getAccounts(kv, ids);
  const found = accts.find((a) => a && (a.email.toLowerCase() === clean || a.username.toLowerCase() === clean)) ?? null;
  if (found) await kv.set(A.username(found.username.toLowerCase()), found.userId);
  return found;
};

/** The agent who owns this host name, if any. */
export const agentIdForDomain = async (kv: KV, host: unknown) => {
  const d = normDomain(host);
  return d ? kv.get(A.domain(d)) : null;
};

/** Claim `next` for the agent and release `prev`; false if another agent already has `next`. */
export const claimDomain = async (kv: KV, userId: string, prev: string, next: string) => {
  if (next === prev) return true;
  if (next && !(await kv.setnx(A.domain(next), userId))) return (await kv.get(A.domain(next))) === userId;
  if (prev && (await kv.get(A.domain(prev))) === userId) await kv.del(A.domain(prev));
  return true;
};

export const claimEmail = async (kv: KV, userId: string, prev: string, next: string) => {
  if (next === prev) return true;
  if (!(await kv.setnx(A.email(next), userId))) return (await kv.get(A.email(next))) === userId;
  if (prev && (await kv.get(A.email(prev))) === userId) await kv.del(A.email(prev));
  return true;
};

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export const startSession = async (kv: KV, userId: string) => {
  const token = randomBytes(32).toString('base64url');
  await kv.set(A.session(tokenHash(token)), JSON.stringify({ userId, at: Date.now() }), SESSION_TTL_SECONDS);
  return token;
};

/** The agent account behind a session token, unless it was started before the last password change. */
export const sessionAccount = async (kv: KV, token: unknown) => {
  if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
  const s = parse<{ userId: string; at: number }>(await kv.get(A.session(tokenHash(token))));
  if (!s) return null;
  const account = await getAccount(kv, s.userId);
  return account && s.at >= (account.passwordChangedAt || 0) ? account : null;
};

export const endSession = (kv: KV, token: unknown) => (typeof token === 'string' ? kv.del(A.session(tokenHash(token))) : Promise.resolve());

/** "jo***@gmail.com", for places the full address isn't needed. */
export const maskEmail = (email: string) => {
  const [name, host] = email.split('@');
  return `${name.slice(0, 2)}***@${host}`;
};
