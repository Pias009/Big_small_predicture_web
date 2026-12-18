/**
 * Role-based admin authentication and authorization:
 * - Roles with per-section permission checkmarks (`overview`, `game`, `risk`, `users`, `footprints`,
 *   `gateway`, `requests`, `payments`, `agents`, `affiliates`, `offers`, `support`, `testing`, `roles`).
 * - Admin/staff logins (`loginId` or `email` + `password`) verified with scrypt + timingSafeEqual.
 * - Session tokens prefixed with `adm_` stored in KV with 7-day TTL and invalidated on password change.
 * - Master `ADMIN_KEY` continues to work as full Super Admin for owner access and automated scripts.
 */
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { KV } from './_store.js';

export const ALL_ADMIN_SECTIONS = [
  'overview',
  'alerts',
  'game',
  'risk',
  'users',
  'footprints',
  'gateway',
  'requests',
  'payments',
  'agents',
  'affiliates',
  'offers',
  'support',
  'testing',
  'profit_split',
  'roles',
] as const;

export type AdminSectionId = (typeof ALL_ADMIN_SECTIONS)[number];

export interface AdminRole {
  id: string;
  name: string;
  description: string;
  permissions: AdminSectionId[];
  isSystem?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminStaff {
  id: string;
  loginId: string;
  username: string;
  email: string;
  roleId: string;
  status: 'active' | 'blocked';
  salt: string;
  passwordHash: string;
  passwordChangedAt: number;
  createdAt: string;
  lastLoginAt?: string;
  /** The Main Admin (site owner): cannot be blocked, demoted or deleted, and only they can edit this account. */
  isOwner?: boolean;
}

export interface AdminIdentity {
  id: string;
  loginId: string;
  username: string;
  email: string;
  roleId: string;
  roleName: string;
  permissions: AdminSectionId[];
  isMaster: boolean;
  isOwner: boolean;
}

export const ADM = {
  role: (id: string) => `adm:role:${id}`,
  roles: 'adm:roles',
  user: (id: string) => `adm:user:${id}`,
  users: 'adm:users',
  login: (loginId: string) => `adm:login:${loginId}`,
  email: (email: string) => `adm:email:${email}`,
  session: (tokenHash: string) => `adm:sess:${tokenHash}`,
  failedLogins: (id: string) => `adm:fail:${id}`,
  owner: 'adm:owner',
};

/**
 * Main Admin (owner) seeded on first use. Only a scrypt hash of the initial password is kept here;
 * set MAIN_ADMIN_PASSWORD to seed a different one. Once seeded, the password lives in KV and is
 * changed from the admin panel (Roles & Staff → My login), never from this file.
 */
const MAIN_ADMIN = {
  loginId: 'devamatullah',
  email: 'devamatullah@gmail.com',
  username: 'Main Admin',
  salt: 'dff0944762d0beeafee70c640477dfbe',
  passwordHash:
    '12e5bd43d998539bce95c970d7003debf7d8c8ecf9b5e6aa738fdae226e99649c7acbc386e39c3bb62a20875df480a4cff6ae18dd7a52b700946337da1dede31',
};

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
export const ADMIN_MAX_FAILED_LOGINS = 8;
export const ADMIN_FAILED_WINDOW_SECONDS = 60 * 15;

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

export const normLoginId = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._@-]/g, '')
    .slice(0, 64);

export const normAdminEmail = (v: unknown) => {
  const e = String(v ?? '').trim().toLowerCase();
  return e.length <= 120 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e) ? e : '';
};

export const adminPasswordProblem = (pw: unknown) =>
  typeof pw !== 'string' || pw.length < 6 ? 'Password must be at least 6 characters' : pw.length > 128 ? 'Password is too long' : null;

const hashPassword = (password: string, salt: string) => scryptSync(password, salt, 64).toString('hex');

export const withAdminPassword = (
  staff: Omit<AdminStaff, 'salt' | 'passwordHash' | 'passwordChangedAt'>,
  password: string
): AdminStaff => {
  const salt = randomBytes(16).toString('hex');
  return { ...staff, salt, passwordHash: hashPassword(password, salt), passwordChangedAt: Date.now() };
};

export const checkAdminPassword = (staff: AdminStaff, password: string) => {
  const a = Buffer.from(hashPassword(password, staff.salt), 'hex');
  const b = Buffer.from(staff.passwordHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export const sanitizeSections = (raw: unknown): AdminSectionId[] => {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<AdminSectionId>();
  for (const s of raw) {
    if ((ALL_ADMIN_SECTIONS as readonly string[]).includes(String(s))) valid.add(s as AdminSectionId);
  }
  return ALL_ADMIN_SECTIONS.filter((s) => valid.has(s));
};

export const getRole = async (kv: KV, id: string) => parse<AdminRole>(await kv.get(ADM.role(id)));

export const listRoles = async (kv: KV): Promise<AdminRole[]> => {
  await ensureBootstrapAdmin(kv);
  const ids = [...new Set(await kv.lrange(ADM.roles))];
  const rows = await kv.mget(ids.map(ADM.role));
  return rows.map((r) => parse<AdminRole>(r)).filter((x): x is AdminRole => !!x);
};

export const saveRole = (kv: KV, role: AdminRole) => kv.set(ADM.role(role.id), JSON.stringify(role));

export const getStaff = async (kv: KV, id: string) => parse<AdminStaff>(await kv.get(ADM.user(id)));

export const listStaff = async (kv: KV): Promise<AdminStaff[]> => {
  await ensureBootstrapAdmin(kv);
  const ids = [...new Set(await kv.lrange(ADM.users))];
  const rows = await kv.mget(ids.map(ADM.user));
  return rows.map((r) => parse<AdminStaff>(r)).filter((x): x is AdminStaff => !!x);
};

export const saveStaff = (kv: KV, staff: AdminStaff) => kv.set(ADM.user(staff.id), JSON.stringify(staff));

export const staffByLogin = async (kv: KV, rawLogin: string): Promise<AdminStaff | null> => {
  const key = normLoginId(rawLogin);
  if (!key) return null;
  const byLogin = await kv.get(ADM.login(key));
  if (byLogin) return getStaff(kv, byLogin);
  const byEmail = await kv.get(ADM.email(key));
  return byEmail ? getStaff(kv, byEmail) : null;
};

export const startAdminSession = async (kv: KV, adminId: string) => {
  const token = 'adm_' + randomBytes(32).toString('base64url');
  await kv.set(ADM.session(tokenHash(token)), JSON.stringify({ adminId, at: Date.now() }), SESSION_TTL_SECONDS);
  return token;
};

export const endAdminSession = (kv: KV, token: unknown) =>
  typeof token === 'string' && token.startsWith('adm_') ? kv.del(ADM.session(tokenHash(token))) : Promise.resolve();

/** Create the Main Admin account once (or promote an existing account with that email to Main Admin). */
const ensureMainAdmin = async (kv: KV) => {
  const ownerId = await kv.get(ADM.owner);
  if (ownerId && (await getStaff(kv, ownerId))) return;

  const byEmail = await kv.get(ADM.email(MAIN_ADMIN.email));
  const existing = byEmail ? await getStaff(kv, byEmail) : null;
  const id = existing?.id ?? `adm-${randomUUID().slice(0, 8)}`;
  // Claim the owner slot first so concurrent cold starts don't create two Main Admins.
  if (ownerId) await kv.del(ADM.owner);
  if (!(await kv.setnx(ADM.owner, id))) return;

  const now = new Date().toISOString();
  const base = {
    id,
    loginId: existing?.loginId ?? MAIN_ADMIN.loginId,
    username: existing?.username ?? MAIN_ADMIN.username,
    email: MAIN_ADMIN.email,
    roleId: 'super-admin',
    status: 'active' as const,
    createdAt: existing?.createdAt ?? now,
    lastLoginAt: existing?.lastLoginAt,
    isOwner: true,
  };
  const envPw = process.env.MAIN_ADMIN_PASSWORD;
  const owner: AdminStaff =
    envPw && !adminPasswordProblem(envPw)
      ? withAdminPassword(base, envPw)
      : { ...base, salt: MAIN_ADMIN.salt, passwordHash: MAIN_ADMIN.passwordHash, passwordChangedAt: Date.now() };

  if (!existing) {
    const loginTaken = await kv.get(ADM.login(owner.loginId));
    if (loginTaken && loginTaken !== id) owner.loginId = `${MAIN_ADMIN.loginId}-${id.slice(4)}`;
    await kv.set(ADM.login(owner.loginId), id);
    await kv.set(ADM.email(owner.email), id);
  }
  await saveStaff(kv, owner);
  if (!existing) await kv.rpush(ADM.users, id);
};

/** Ensure the built-in Super Admin role and the Main Admin account exist. */
export const ensureBootstrapAdmin = async (kv: KV) => {
  const superId = 'super-admin';
  const existing = await getRole(kv, superId);
  if (!existing) {
    const now = new Date().toISOString();
    const superRole: AdminRole = {
      id: superId,
      name: 'Super Admin',
      description: 'Full access to every control panel section, roles and staff management',
      permissions: [...ALL_ADMIN_SECTIONS],
      isSystem: true,
      createdAt: now,
      updatedAt: now,
    };
    if (await kv.setnx(ADM.role(superId), JSON.stringify(superRole))) {
      await kv.rpush(ADM.roles, superId);
    }
  }

  await ensureMainAdmin(kv);

  // Seed default superadmin account only when no staff exist AND either ADMIN_INITIAL_PASSWORD is set
  // or running locally without ADMIN_KEY on non-Vercel environments.
  const existingUsers = await kv.lrange(ADM.users, 0, 0);
  const initialPw = process.env.ADMIN_INITIAL_PASSWORD || (!process.env.VERCEL && !process.env.ADMIN_KEY ? 'admin123' : '');
  if (existingUsers.length === 0 && initialPw) {
    const id = `adm-${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const staff = withAdminPassword(
      {
        id,
        loginId: 'admin',
        username: 'Super Admin',
        email: 'admin@apex.local',
        roleId: superId,
        status: 'active',
        createdAt: now,
      },
      initialPw
    );
    if (await kv.setnx(ADM.login('admin'), id)) {
      await kv.setnx(ADM.email('admin@apex.local'), id);
      await saveStaff(kv, staff);
      await kv.rpush(ADM.users, id);
    }
  }
};

export const isMasterAdminKey = (key: string | null | undefined): boolean => {
  if (!key) return false;
  if (process.env.ADMIN_KEY) return key === process.env.ADMIN_KEY;
  if (!process.env.VERCEL) return key === 'apex-secret-key';
  return false;
};

/** Resolve an `adm_...` session token or Master Key to an AdminIdentity, or null if invalid. */
export const resolveAdminIdentity = async (kv: KV, key: string | null | undefined): Promise<AdminIdentity | null> => {
  if (!key) return null;
  if (isMasterAdminKey(key)) {
    return {
      id: 'master',
      loginId: 'master',
      username: 'Master Admin',
      email: '',
      roleId: 'super-admin',
      roleName: 'Super Admin',
      permissions: [...ALL_ADMIN_SECTIONS],
      isMaster: true,
      isOwner: false,
    };
  }
  if (!key.startsWith('adm_') || key.length < 24 || key.length > 160) return null;
  const sess = parse<{ adminId: string; at: number }>(await kv.get(ADM.session(tokenHash(key))));
  if (!sess) return null;
  const staff = await getStaff(kv, sess.adminId);
  if (!staff || staff.status !== 'active' || sess.at < (staff.passwordChangedAt || 0)) return null;
  const role = await getRole(kv, staff.roleId);
  if (!role) return null;
  return {
    id: staff.id,
    loginId: staff.loginId,
    username: staff.username,
    email: staff.email,
    roleId: role.id,
    roleName: role.name,
    permissions: role.id === 'super-admin' ? [...ALL_ADMIN_SECTIONS] : sanitizeSections(role.permissions),
    isMaster: false,
    isOwner: !!staff.isOwner,
  };
};

export const isSuperAdminIdentity = (who: AdminIdentity) => who.isMaster || who.isOwner || who.roleId === 'super-admin';

export type AdminAuthCheck =
  | { ok: true; identity: AdminIdentity }
  | { ok: false; status: 401 | 403; error: string };

/**
 * Authorize an admin request.
 * - Accepts a Master `ADMIN_KEY` (all permissions) or an `adm_...` session token.
 * - If `requiredSections` is provided, requires at least one of those sections in the role's permissions.
 * - For `strictToken = true` (used on `/api/admin` UI auth), an empty key is always rejected with 401.
 */
export const authorizeAdmin = async (
  kv: KV,
  key: string | null | undefined,
  requiredSections?: AdminSectionId[],
  strictToken = false
): Promise<AdminAuthCheck> => {
  // Backwards-compatible local script support only when key is omitted on non-strict legacy endpoints
  // AND no strict login token was passed. Note: UI always sends a token or Master Key after login.
  if (!key && !strictToken && !process.env.ADMIN_KEY && !process.env.VERCEL) {
    return {
      ok: true,
      identity: {
        id: 'local-dev',
        loginId: 'local-dev',
        username: 'Local Admin',
        email: '',
        roleId: 'super-admin',
        roleName: 'Super Admin',
        permissions: [...ALL_ADMIN_SECTIONS],
        isMaster: true,
        isOwner: false,
      },
    };
  }

  const identity = await resolveAdminIdentity(kv, key);
  if (!identity) {
    const msg =
      !process.env.ADMIN_KEY && process.env.VERCEL
        ? 'Set an ADMIN_KEY environment variable in Vercel and redeploy to use the admin panel.'
        : 'Admin authentication required';
    return { ok: false, status: 401, error: msg };
  }

  if (requiredSections && requiredSections.length > 0 && !identity.isMaster) {
    const allowed = requiredSections.some((s) => identity.permissions.includes(s));
    if (!allowed) {
      return {
        ok: false,
        status: 403,
        error: `Access denied: your "${identity.roleName}" role does not have permission for this section.`,
      };
    }
  }

  return { ok: true, identity };
};
