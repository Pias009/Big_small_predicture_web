/**
 * /api/agent — agent accounts: the admin creates them, agents sign in to see their players and
 * commission, and a sign-up page asks which agent owns the domain it was opened on.
 *
 * Public:
 *   GET  ?action=domain&host=HOST          { code, agent } of the agent who owns this domain
 * Agent:
 *   POST ?action=login   { email, password }   { token, ...dashboard }
 *   POST ?action=me      { token }             players, net loss, commission due and paid
 *   POST ?action=withdraw { token, method, account, amount }   to the admin's withdrawal queue
 *   POST ?action=logout  { token }
 * Admin (header x-admin-key):
 *   POST ?action=create  { email, password, username, domain?, rate? }   rate defaults to 75 (% of net loss)
 *   POST ?action=edit    { id, email?, password?, username?, domain?, rate? }
 *
 * Commission is booked as bets settle (accrueAgent in _users.ts) and paid by the admin with
 * /api/users?action=pay-agent.
 */
import { randomBytes } from 'node:crypto';
import { adminDenied, getStore, isAdmin, metaFrom, type ClientMeta, type KV } from './_store.js';
import { myWithdrawals, requestWithdrawal, WITHDRAW_LIMITS } from './deposit.js';
import { balanceOf, ledgerOf } from './_wallet.js';
import {
  A,
  accountByEmail,
  checkPassword,
  claimDomain,
  claimEmail,
  endSession,
  FAILED_LOGIN_WINDOW_SECONDS,
  getAccount,
  maskEmail,
  MAX_FAILED_LOGINS,
  normDomain,
  normEmail,
  passwordProblem,
  saveAccount,
  sessionAccount,
  startSession,
  withPassword,
  agentIdForDomain,
  type AgentAccount,
} from './_agents.js';
import { agentPlayersOf, DEFAULT_AGENT_RATE, getProfile, getProfiles, saveProfile, statsOf, track, U, type UserProfile } from './_users.js';
import { inviteCodeOf, registerAgentMember } from './referral.js';

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const cents = (v: string | null) => (Number(v) || 0) / 100;

const parseRate = (v: unknown): number | null => {
  const r = Number(v);
  return v !== '' && v !== null && Number.isFinite(r) && r >= 0 && r <= 100 ? Math.round(r * 100) / 100 : null;
};

/* ------------------------------------------------------------------ agent */

/** What an agent sees after signing in. */
const dashboard = async (kv: KV, account: AgentAccount, profile: UserProfile) => {
  const id = account.userId;
  const [code, balance, ledger, withdrawals, vol, loss, due, paid, players] = await Promise.all([
    inviteCodeOf(kv, id),
    balanceOf(kv, id),
    ledgerOf(kv, id, 20),
    myWithdrawals(kv, id),
    kv.get(U.agentVolume(id)),
    kv.get(U.agentLoss(id)),
    kv.get(U.agentDue(id)),
    kv.get(U.agentPaid(id)),
    agentPlayersOf(kv, id),
  ]);
  const stats = await statsOf(kv, players.map((p) => p.userId));
  const inviters = new Map((await getProfiles(kv, [...new Set(players.map((p) => p.referredBy).filter((x): x is string => !!x && x !== id))])).map((p) => [p.userId, p.username]));
  return {
    agent: {
      userId: id,
      username: profile.username,
      email: account.email,
      domain: account.domain,
      rate: profile.agentRate,
      status: profile.status,
      createdAt: account.createdAt,
    },
    code,
    balance,
    ledger: ledger.filter((e) => e.type === 'commission' || e.type === 'adjust'),
    withdrawals: withdrawals.map(({ id: wid, method, account: to, amount, status, payoutTrx, note, createdAt }) => ({
      id: wid,
      method,
      account: to,
      amount,
      status,
      payoutTrx,
      note,
      createdAt,
    })),
    withdrawLimits: WITHDRAW_LIMITS,
    totals: {
      players: players.length,
      volume: cents(vol),
      loss: cents(loss),
      due: cents(due),
      paid: cents(paid),
    },
    players: players
      .map((p, i) => ({
        username: p.username,
        joinedAt: p.createdAt,
        lastSeenAt: p.lastSeenAt,
        status: p.status,
        /** Who invited them, when it wasn't the agent directly. */
        via: p.referredBy && p.referredBy !== id ? inviters.get(p.referredBy) ?? null : null,
        bets: stats[i].bets,
        staked: stats[i].staked,
        won: stats[i].won,
        loss: Math.round((stats[i].staked - stats[i].won) * 100) / 100,
        deposited: stats[i].deposited,
      }))
      .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt))
      .slice(0, 500),
  };
};

const login = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const email = normEmail(input.email);
  const password = typeof input.password === 'string' ? input.password : '';
  if (!email || !password) return fail(400, 'Enter your email and password');
  const failed = Number(await kv.get(A.failedLogins(email))) || 0;
  if (failed >= MAX_FAILED_LOGINS) return fail(429, 'Too many attempts. Try again in 15 minutes.');

  const account = await accountByEmail(kv, email);
  const profile = account ? await getProfile(kv, account.userId) : null;
  if (!account || !profile || profile.role !== 'agent' || !checkPassword(account, password)) {
    const n = await kv.incrbyGet(A.failedLogins(email), 1);
    if (n === 1) await kv.expire(A.failedLogins(email), FAILED_LOGIN_WINDOW_SECONDS);
    return fail(401, 'Wrong email or password');
  }
  if (profile.status === 'blocked') return fail(403, 'This agent account is suspended');
  await kv.del(A.failedLogins(email));
  const token = await startSession(kv, account.userId);
  await track(kv, account.userId, profile.username, 'login', 'Agent panel');
  return ok({ token, ...(await dashboard(kv, account, profile)) });
};

/** The signed-in agent, or the error to send back. */
const signedIn = async (kv: KV, token: unknown): Promise<{ account: AgentAccount; profile: UserProfile } | Result> => {
  const account = await sessionAccount(kv, token);
  const profile = account ? await getProfile(kv, account.userId) : null;
  if (!account || !profile || profile.role !== 'agent') return fail(401, 'Please sign in again');
  if (profile.status === 'blocked') return fail(403, 'This agent account is suspended');
  return { account, profile };
};

const me = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  return ok(await dashboard(kv, s.account, s.profile));
};

/** Cash out commission paid into the agent's wallet; the admin pays it from the Requests page like a player's. */
const withdraw = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const s = await signedIn(kv, input.token);
  if ('status' in s) return s;
  const r = await requestWithdrawal(
    kv,
    { userId: s.account.userId, username: s.profile.username, method: input.method, account: input.account, amount: input.amount },
    meta
  );
  if (r.status !== 200) return r;
  return ok(await dashboard(kv, s.account, s.profile));
};

/* ------------------------------------------------------------------ admin */

const create = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const email = normEmail(input.email);
  const username = text(input.username, 24);
  const domain = input.domain ? normDomain(input.domain) : '';
  const rate = input.rate === undefined || input.rate === '' ? DEFAULT_AGENT_RATE : parseRate(input.rate);
  if (!email) return fail(400, 'Enter a valid email address');
  if (!username) return fail(400, 'Enter a username for the agent');
  const pwError = passwordProblem(input.password);
  if (pwError) return fail(400, pwError);
  if (input.domain && !domain) return fail(400, 'Enter a domain like agent1.example.com');
  if (rate === null) return fail(400, 'Commission must be between 0% and 100% of net loss');

  const userId = `agent-${randomBytes(8).toString('hex')}`;
  if (!(await claimEmail(kv, userId, '', email))) return fail(409, 'Another agent already uses this email');
  if (domain && !(await claimDomain(kv, userId, '', domain))) {
    await kv.del(A.email(email));
    return fail(409, 'Another agent already uses this domain');
  }

  const now = new Date().toISOString();
  const profile: UserProfile = {
    userId,
    username,
    contact: maskEmail(email),
    createdAt: now,
    lastSeenAt: now,
    lastIp: '',
    lastCountry: '',
    lastDevice: '',
    status: 'active',
    blockReason: '',
    role: 'agent',
    agentRate: rate,
    referredBy: null,
    agentId: null,
    note: '',
  };
  const account = withPassword({ userId, email, username, domain, createdAt: now }, input.password as string);
  await saveAccount(kv, account);
  await saveProfile(kv, profile);
  await kv.rpush(U.all, userId);
  await kv.rpush(A.list, userId);
  const code = await registerAgentMember(kv, { userId, username, contact: profile.contact });
  await track(kv, userId, username, 'role', `Agent created · ${rate}% of players' net loss${domain ? ` · ${domain}` : ''}`);
  return ok({ agent: { userId, username, email, domain, rate, code } });
};

const edit = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const id = String(input.id ?? '');
  const profile = await getProfile(kv, id);
  if (!profile || profile.role !== 'agent') return fail(404, 'Agent not found');
  let account = await getAccount(kv, id);

  const email = input.email !== undefined ? normEmail(input.email) : account?.email ?? '';
  const username = input.username !== undefined ? text(input.username, 24) : profile.username;
  const domain = input.domain !== undefined ? (input.domain ? normDomain(input.domain) : '') : account?.domain ?? '';
  const password = typeof input.password === 'string' && input.password ? input.password : null;
  const rate = input.rate !== undefined ? parseRate(input.rate) : profile.agentRate;

  if (input.email !== undefined && !email) return fail(400, 'Enter a valid email address');
  if (!username) return fail(400, 'Enter a username for the agent');
  if (input.domain && !domain) return fail(400, 'Enter a domain like agent1.example.com');
  if (rate === null) return fail(400, 'Commission must be between 0% and 100% of net loss');
  if (password) {
    const pwError = passwordProblem(password);
    if (pwError) return fail(400, pwError);
  }
  // A player promoted to agent from the Users page gets a login here
  if (!account && (!email || !password)) return fail(400, 'Set an email and password so this agent can sign in');

  const prevEmail = account?.email ?? '';
  const prevDomain = account?.domain ?? '';
  if (email && !(await claimEmail(kv, id, prevEmail, email))) return fail(409, 'Another agent already uses this email');
  if (!(await claimDomain(kv, id, prevDomain, domain))) return fail(409, 'Another agent already uses this domain');

  const base = { userId: id, email, username, domain, createdAt: account?.createdAt ?? new Date().toISOString() };
  account = password ? withPassword(base, password) : { ...account!, ...base };
  await saveAccount(kv, account);
  if (!prevEmail) await kv.rpush(A.list, id);

  const changes: string[] = [];
  if (rate !== profile.agentRate) changes.push(`${rate}% of net loss`);
  if (domain !== prevDomain) changes.push(domain ? `domain ${domain}` : 'domain removed');
  if (password) changes.push('password reset');
  await saveProfile(kv, { ...profile, username, agentRate: rate, contact: maskEmail(email) });
  if (!(await inviteCodeOf(kv, id))) await registerAgentMember(kv, { userId: id, username, contact: maskEmail(email) });
  if (changes.length) await track(kv, id, username, 'role', `Agent · ${changes.join(' · ')}`);
  return ok({ agent: { userId: id, username, email, domain, rate } });
};

/* ------------------------------------------------------------------ route */

/** Shared by the Vercel Function below and server.ts. */
export async function handleAgent(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta: ClientMeta = { ip: '', country: '', device: '' }
): Promise<Result> {
  const { kv } = getStore();
  try {
    if (method === 'GET' && action === 'domain') {
      const id = await agentIdForDomain(kv, input.host);
      const [profile, code] = id ? await Promise.all([getProfile(kv, id), inviteCodeOf(kv, id)]) : [null, null];
      if (!profile || profile.role !== 'agent' || profile.status !== 'active' || !code) return fail(404, 'No agent on this domain');
      return ok({ code, agent: profile.username });
    }
    if (method !== 'POST') return fail(405, 'Use POST');
    if (action === 'login') return login(kv, input);
    if (action === 'me') return me(kv, input);
    if (action === 'withdraw') return withdraw(kv, input, meta);
    if (action === 'logout') {
      await endSession(kv, input.token);
      return ok({ ok: true });
    }
    if (!isAdmin(adminKey)) return fail(401, adminDenied());
    if (action === 'create') return create(kv, input);
    if (action === 'edit') return edit(kv, input);
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[agent]', err);
    return fail(500, 'Agent service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleAgent(
    request.method,
    url.searchParams.get('action') || '',
    input,
    request.headers.get('x-admin-key'),
    metaFrom((n) => request.headers.get(n))
  );
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
