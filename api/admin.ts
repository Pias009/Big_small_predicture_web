/**
 * /api/admin — unified ID/password login (Admin & Agent redirect) and Role-Based Access Control (RBAC).
 *
 * Public:
 *   POST ?action=login       { loginId, password }  -> { accountType: 'admin' | 'agent', redirectTo, token, ... }
 *   POST ?action=unlock-key  { adminKey }           -> { accountType: 'admin', redirectTo: '/admin/overview', token, admin }
 *   POST ?action=logout      { token }
 *
 * Authenticated Admin (header x-admin-key):
 *   GET  ?action=me                                 -> { admin, sections }
 *   GET  ?action=roles                              -> { roles, staff, sections }        (requires 'roles')
 *   POST ?action=save-role   { id?, name, description?, permissions }                   (requires 'roles')
 *   POST ?action=delete-role { id }                                                     (requires 'roles')
 *   POST ?action=save-staff  { id?, loginId, username, email?, password?, roleId, status? } (requires 'roles')
 *   POST ?action=delete-staff { id }                                                    (requires 'roles')
 *   POST ?action=update-me   { currentPassword, loginId?, email?, username?, newPassword? } (any staff login)
 *
 * The Main Admin (owner) account can only be edited by itself (or the Master Key), and can never be
 * blocked, moved off Super Admin, or deleted. Changing your own password returns a fresh `token`.
 */
import { randomUUID } from 'node:crypto';
import { getStore, metaFrom, type ClientMeta, type KV } from './_store.js';
import {
  A,
  accountByLogin,
  checkPassword as checkAgentPassword,
  startSession as startAgentSession,
} from './_agents.js';
import { getProfile, track } from './_users.js';
import {
  ADM,
  ADMIN_FAILED_WINDOW_SECONDS,
  ADMIN_MAX_FAILED_LOGINS,
  ALL_ADMIN_SECTIONS,
  adminPasswordProblem,
  authorizeAdmin,
  checkAdminPassword,
  endAdminSession,
  ensureBootstrapAdmin,
  getRole,
  getStaff,
  isMasterAdminKey,
  listRoles,
  listStaff,
  normAdminEmail,
  normLoginId,
  resolveAdminIdentity,
  sanitizeSections,
  saveRole,
  saveStaff,
  staffByLogin,
  startAdminSession,
  withAdminPassword,
  type AdminIdentity,
  type AdminRole,
  type AdminStaff,
} from './_adminAuth.js';

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

const safeStaff = (s: AdminStaff, roleName: string) => ({
  id: s.id,
  loginId: s.loginId,
  username: s.username,
  email: s.email,
  roleId: s.roleId,
  roleName,
  status: s.status,
  isOwner: !!s.isOwner,
  createdAt: s.createdAt,
  lastLoginAt: s.lastLoginAt ?? null,
});

/** Claim a new loginId/email for a staff account, releasing the old keys. Returns an error message or null. */
const claimLoginKeys = async (kv: KV, staffId: string, prev: AdminStaff | null, loginId: string, email: string) => {
  const takenByLogin = await kv.get(ADM.login(loginId));
  if (takenByLogin && takenByLogin !== staffId) return 'This login ID is already in use';
  if (email) {
    const takenByEmail = await kv.get(ADM.email(email));
    if (takenByEmail && takenByEmail !== staffId) return 'This email is already in use';
  }
  if (prev && prev.loginId !== loginId) await kv.del(ADM.login(prev.loginId));
  if (prev && prev.email && prev.email !== email) await kv.del(ADM.email(prev.email));
  await kv.set(ADM.login(loginId), staffId);
  if (email) await kv.set(ADM.email(email), staffId);
  return null;
};

/* ------------------------------------------------------------------ unified login */

const login = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  await ensureBootstrapAdmin(kv);
  const rawLogin = String(input.loginId ?? input.email ?? '').trim();
  const password = typeof input.password === 'string' ? input.password : '';
  if (!rawLogin || !password) return fail(400, 'Enter your login ID (or email) and password');

  const rateKey = normLoginId(rawLogin) || rawLogin.toLowerCase().slice(0, 64);
  const failed = Number(await kv.get(ADM.failedLogins(rateKey))) || 0;
  if (failed >= ADMIN_MAX_FAILED_LOGINS) return fail(429, 'Too many attempts. Try again in 15 minutes.');

  // 1. Check Admin / Staff accounts first
  const staff = await staffByLogin(kv, rawLogin);
  if (staff && checkAdminPassword(staff, password)) {
    if (staff.status === 'blocked') return fail(403, 'This admin account is suspended');
    const role = await getRole(kv, staff.roleId);
    if (!role) return fail(403, 'Assigned role not found. Contact Super Admin.');
    const permissions = role.id === 'super-admin' ? [...ALL_ADMIN_SECTIONS] : sanitizeSections(role.permissions);
    if (permissions.length === 0) return fail(403, 'Your role has no section permissions enabled');

    await kv.del(ADM.failedLogins(rateKey));
    staff.lastLoginAt = new Date().toISOString();
    await saveStaff(kv, staff);
    const token = await startAdminSession(kv, staff.id);
    await track(kv, staff.id, staff.username, 'login', `Admin panel · ${role.name}`, meta);

    return ok({
      accountType: 'admin' as const,
      section: permissions[0],
      token,
      admin: {
        id: staff.id,
        loginId: staff.loginId,
        username: staff.username,
        email: staff.email,
        roleId: role.id,
        roleName: role.name,
        permissions,
        isMaster: false,
        isOwner: !!staff.isOwner,
      },
    });
  }

  // 2. Check Agent accounts (email or username)
  const agentAccount = await accountByLogin(kv, rawLogin);
  const agentProfile = agentAccount ? await getProfile(kv, agentAccount.userId) : null;
  if (agentAccount && agentProfile && agentProfile.role === 'agent' && checkAgentPassword(agentAccount, password)) {
    if (agentProfile.status === 'blocked') return fail(403, 'This agent account is suspended');
    await kv.del(ADM.failedLogins(rateKey));
    const token = await startAgentSession(kv, agentAccount.userId);
    await track(kv, agentAccount.userId, agentProfile.username, 'login', 'Agent panel (unified login)', meta);
    return ok({
      accountType: 'agent' as const,
      redirectTo: '/agent',
      token,
      agent: {
        userId: agentAccount.userId,
        username: agentProfile.username,
        email: agentAccount.email,
      },
    });
  }

  // Track failure
  const n = await kv.incrbyGet(ADM.failedLogins(rateKey), 1);
  if (n === 1) await kv.expire(ADM.failedLogins(rateKey), ADMIN_FAILED_WINDOW_SECONDS);
  return fail(401, 'Wrong login ID or password');
};

const unlockKey = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  await ensureBootstrapAdmin(kv);
  const key = typeof input.adminKey === 'string' ? input.adminKey.trim() : '';
  if (!isMasterAdminKey(key)) return fail(401, 'Invalid Master Admin Key');
  const identity = await resolveAdminIdentity(kv, key);
  return ok({
    accountType: 'admin' as const,
    section: 'overview',
    token: key,
    admin: identity,
  });
};

/* ------------------------------------------------------------------ RBAC management */

const getRolesAndStaff = async (kv: KV): Promise<Result> => {
  const [roles, staff] = await Promise.all([listRoles(kv), listStaff(kv)]);
  const roleMap = new Map(roles.map((r) => [r.id, r.name]));
  const staffCounts = new Map<string, number>();
  for (const s of staff) staffCounts.set(s.roleId, (staffCounts.get(s.roleId) ?? 0) + 1);
  return ok({
    sections: ALL_ADMIN_SECTIONS,
    roles: roles.map((r) => ({ ...r, staffCount: staffCounts.get(r.id) ?? 0 })),
    staff: staff.map((s) => safeStaff(s, roleMap.get(s.roleId) ?? 'Unknown role')).reverse(),
  });
};

const saveRoleHandler = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  await ensureBootstrapAdmin(kv);
  const id = text(input.id, 64);
  const name = text(input.name, 40);
  const description = text(input.description, 160);
  if (!name) return fail(400, 'Enter a role name');
  const permissions = sanitizeSections(input.permissions);
  if (permissions.length === 0) return fail(400, 'Select at least one section permission');

  const roles = await listRoles(kv);
  const existing = id ? roles.find((r) => r.id === id) : undefined;
  if (id && !existing) return fail(404, 'Role not found');
  if (roles.some((r) => r.id !== id && r.name.toLowerCase() === name.toLowerCase())) {
    return fail(409, 'A role with this name already exists');
  }

  const now = new Date().toISOString();
  const role: AdminRole = {
    id: existing?.id ?? `role-${randomUUID().slice(0, 8)}`,
    name,
    description,
    permissions: existing?.id === 'super-admin' ? [...ALL_ADMIN_SECTIONS] : permissions,
    isSystem: existing?.isSystem,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  await saveRole(kv, role);
  if (!existing) await kv.rpush(ADM.roles, role.id);
  return ok({ role });
};

const deleteRoleHandler = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const id = text(input.id, 64);
  if (!id) return fail(400, 'Missing role id');
  if (id === 'super-admin') return fail(400, 'The Super Admin role cannot be deleted');
  const existing = await getRole(kv, id);
  if (!existing) return fail(404, 'Role not found');

  const staff = await listStaff(kv);
  if (staff.some((s) => s.roleId === id)) {
    return fail(409, 'Reassign or delete staff members using this role before deleting it');
  }

  await kv.del(ADM.role(id));
  return ok({ deleted: id });
};

const saveStaffHandler = async (kv: KV, input: Record<string, unknown>, actor: AdminIdentity): Promise<Result> => {
  await ensureBootstrapAdmin(kv);
  const actorId = actor.id;
  const id = text(input.id, 64);
  const existing = id ? await getStaff(kv, id) : null;
  if (id && !existing) return fail(404, 'Admin account not found');
  if (existing?.isOwner && !actor.isOwner && !actor.isMaster) {
    return fail(403, 'Only the Main Admin can change the Main Admin account');
  }
  if (existing?.isOwner && (input.status === 'blocked' || text(input.roleId, 64) !== 'super-admin')) {
    return fail(400, 'The Main Admin must stay active with the Super Admin role');
  }

  const loginId = normLoginId(input.loginId);
  const username = text(input.username, 40) || loginId;
  const email = input.email ? normAdminEmail(input.email) : '';
  const roleId = text(input.roleId, 64);
  const status = input.status === 'blocked' ? 'blocked' : 'active';
  const password = typeof input.password === 'string' && input.password ? input.password : null;

  if (!loginId || loginId.length < 3) return fail(400, 'Login ID must be at least 3 characters (letters, numbers, ., _, -)');
  if (input.email && !email) return fail(400, 'Enter a valid email address or leave blank');
  const role = await getRole(kv, roleId);
  if (!role) return fail(400, 'Select a valid role');
  if (!existing && !password) return fail(400, 'Enter a password (at least 6 characters)');
  if (password) {
    const pwErr = adminPasswordProblem(password);
    if (pwErr) return fail(400, pwErr);
  }
  if (existing && existing.id === actorId && status === 'blocked') {
    return fail(400, 'You cannot block your own active admin account');
  }

  if (existing?.isOwner && !email) return fail(400, 'The Main Admin needs an email address');

  const staffId = existing?.id ?? `adm-${randomUUID().slice(0, 8)}`;
  const keyErr = await claimLoginKeys(kv, staffId, existing, loginId, email);
  if (keyErr) return fail(409, keyErr);

  const now = new Date().toISOString();
  const base = {
    id: staffId,
    loginId,
    username,
    email,
    roleId,
    status,
    createdAt: existing?.createdAt ?? now,
    lastLoginAt: existing?.lastLoginAt,
    ...(existing?.isOwner ? { isOwner: true } : {}),
  } as const;

  const next: AdminStaff = password
    ? withAdminPassword(base, password)
    : {
        ...existing!,
        ...base,
      };

  await saveStaff(kv, next);
  if (!existing) await kv.rpush(ADM.users, staffId);
  // A password change signs out every session of that account; keep the editor signed in if it was themselves.
  const token = password && staffId === actorId ? await startAdminSession(kv, staffId) : undefined;
  return ok({ staff: safeStaff(next, role.name), ...(token ? { token } : {}) });
};

/** Any signed-in staff member changes their own login ID, email, name and/or password. */
const updateMeHandler = async (kv: KV, input: Record<string, unknown>, actor: AdminIdentity): Promise<Result> => {
  if (actor.isMaster) return fail(400, 'The Master Key has no login account to change');
  const me = await getStaff(kv, actor.id);
  if (!me) return fail(404, 'Admin account not found');
  const current = typeof input.currentPassword === 'string' ? input.currentPassword : '';
  if (!current || !checkAdminPassword(me, current)) return fail(401, 'Current password is wrong');

  const loginId = input.loginId === undefined ? me.loginId : normLoginId(input.loginId);
  const email = input.email === undefined ? me.email : input.email ? normAdminEmail(input.email) : '';
  const username = input.username === undefined ? me.username : text(input.username, 40) || loginId;
  const newPassword = typeof input.newPassword === 'string' && input.newPassword ? input.newPassword : null;

  if (!loginId || loginId.length < 3) return fail(400, 'Login ID must be at least 3 characters (letters, numbers, ., _, -)');
  if (input.email && !email) return fail(400, 'Enter a valid email address or leave blank');
  if (me.isOwner && !email) return fail(400, 'The Main Admin needs an email address');
  if (newPassword) {
    const pwErr = adminPasswordProblem(newPassword);
    if (pwErr) return fail(400, pwErr);
  }

  const keyErr = await claimLoginKeys(kv, me.id, me, loginId, email);
  if (keyErr) return fail(409, keyErr);

  const base = { ...me, loginId, email, username };
  const next: AdminStaff = newPassword ? { ...withAdminPassword(base, newPassword), isOwner: me.isOwner } : base;
  await saveStaff(kv, next);
  const token = newPassword ? await startAdminSession(kv, me.id) : undefined;
  const role = await getRole(kv, me.roleId);
  return ok({ staff: safeStaff(next, role?.name ?? 'Unknown role'), ...(token ? { token } : {}) });
};

const deleteStaffHandler = async (kv: KV, input: Record<string, unknown>, actorId: string): Promise<Result> => {
  const id = text(input.id, 64);
  if (!id) return fail(400, 'Missing admin id');
  if (id === actorId) return fail(400, 'You cannot delete your own active admin account');
  const existing = await getStaff(kv, id);
  if (!existing) return fail(404, 'Admin account not found');
  if (existing.isOwner) return fail(400, 'The Main Admin account cannot be deleted');

  await kv.del(ADM.user(id));
  await kv.del(ADM.login(existing.loginId));
  if (existing.email) await kv.del(ADM.email(existing.email));
  return ok({ deleted: id });
};

/* ------------------------------------------------------------------ route */

export async function handleAdmin(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta: ClientMeta = { ip: '', country: '', device: '' }
): Promise<Result> {
  const { kv } = getStore();
  try {
    if (method === 'POST' && action === 'login') return login(kv, input, meta);
    if (method === 'POST' && action === 'unlock-key') return unlockKey(kv, input);
    if (method === 'POST' && action === 'logout') {
      await endAdminSession(kv, input.token);
      return ok({ ok: true });
    }

    if (method === 'GET' && action === 'me') {
      const auth = await authorizeAdmin(kv, adminKey, undefined, true);
      if (!auth.ok) return fail(auth.status, auth.error);
      return ok({ admin: auth.identity, sections: ALL_ADMIN_SECTIONS });
    }

    if (method === 'POST' && action === 'update-me') {
      const auth = await authorizeAdmin(kv, adminKey, undefined, true);
      if (!auth.ok) return fail(auth.status, auth.error);
      return updateMeHandler(kv, input, auth.identity);
    }

    const auth = await authorizeAdmin(kv, adminKey, ['roles'], true);
    if (!auth.ok) return fail(auth.status, auth.error);

    if (method === 'GET' && action === 'roles') return getRolesAndStaff(kv);
    if (method === 'POST' && action === 'save-role') return saveRoleHandler(kv, input);
    if (method === 'POST' && action === 'delete-role') return deleteRoleHandler(kv, input);
    if (method === 'POST' && action === 'save-staff') return saveStaffHandler(kv, input, auth.identity);
    if (method === 'POST' && action === 'delete-staff') return deleteStaffHandler(kv, input, auth.identity.id);

    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[admin]', err);
    return fail(500, 'Admin auth service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleAdmin(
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
