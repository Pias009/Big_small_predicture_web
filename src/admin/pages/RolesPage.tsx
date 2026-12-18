import React, { useMemo, useState } from 'react';
import { Ban, Check, Copy, Crown, KeyRound, Link2, Pencil, Plus, Search, Shield, ShieldCheck, Trash2, UserCog, Users } from 'lucide-react';
import {
  ADMIN_SECTIONS_META,
  adminAuthApi,
  type AdminRoleDto,
  type AdminSection,
  type AdminStaffDto,
} from '../adminClient';
import {
  ago,
  Badge,
  Button,
  Card,
  Dialog,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  Loading,
  PageHeader,
  RefreshButton,
  Stat,
  Tabs,
  useAction,
  useAdmin,
  useAdminContext,
} from '../ui';

const GROUP_ORDER = ['Overview', 'Game', 'Players', 'Money', 'Growth', 'Developer', 'Administration'];

const RoleDialog: React.FC<{ open: boolean; role: AdminRoleDto | null; onClose: () => void }> = ({ open, role, onClose }) => {
  const act = useAction();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [perms, setPerms] = useState<AdminSection[]>(['overview']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSuper = role?.id === 'super-admin';

  React.useEffect(() => {
    if (!open) return;
    setName(role?.name ?? '');
    setDescription(role?.description ?? '');
    setPerms(role?.permissions ?? ['overview']);
    setError(null);
  }, [open, role]);

  if (!open) return null;

  const toggle = (id: AdminSection) => {
    if (isSuper || id === 'profit_split') return;
    setPerms((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  };

  const selectAll = () => {
    if (!isSuper) setPerms(ADMIN_SECTIONS_META.filter((s) => s.id !== 'profit_split').map((s) => s.id));
  };
  const clearAll = () => {
    if (!isSuper) setPerms([]);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Enter a role name');
    if (perms.length === 0) return setError('Select at least one section permission');
    setBusy(true);
    const err = await act((k) =>
      adminAuthApi.saveRole(
        {
          ...(role ? { id: role.id } : {}),
          name: name.trim(),
          description: description.trim(),
          permissions: perms,
        },
        k
      )
    );
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={role ? `Edit role · ${role.name}` : 'Create new role'}>
      <form onSubmit={submit} className="max-h-[78dvh] space-y-4 overflow-y-auto pr-1">
        <Field label="Role name">
          <input
            required
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Finance Manager, Support Lead"
            className={inputCls}
          />
        </Field>
        <Field label="Description (optional)">
          <input
            maxLength={160}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this role is responsible for"
            className={inputCls}
          />
        </Field>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              Section Permissions ({perms.length} / {ADMIN_SECTIONS_META.length} checked)
            </span>
            {!isSuper && (
              <div className="flex gap-2">
                <button type="button" onClick={selectAll} className="text-xs font-semibold text-amber-300 hover:underline">
                  Select all
                </button>
                <span className="text-slate-600">·</span>
                <button type="button" onClick={clearAll} className="text-xs font-semibold text-slate-400 hover:text-white">
                  Clear
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            {GROUP_ORDER.map((group) => {
              const items = ADMIN_SECTIONS_META.filter((s) => s.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group}>
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">{group}</p>
                  <div className="grid gap-1.5">
                    {items.map((sec) => {
                      const lockedSuperSection = !isSuper && sec.id === 'profit_split';
                      const checked = !lockedSuperSection && perms.includes(sec.id);
                      return (
                        <label
                          key={sec.id}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors ${
                            checked
                              ? 'border-emerald-500/40 bg-emerald-500/10'
                              : 'border-slate-800/80 bg-slate-900/60 hover:border-slate-700'
                          } ${isSuper || lockedSuperSection ? 'cursor-not-allowed opacity-70' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isSuper || lockedSuperSection}
                            onChange={() => toggle(sec.id)}
                            className="sr-only"
                          />
                          <span
                            className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border transition-colors ${
                              checked
                                ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                                : 'border-slate-600 bg-slate-950 text-transparent'
                            }`}
                          >
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold text-slate-100">
                              {sec.label}
                              {lockedSuperSection && (
                                <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                  Super Admin only
                                </span>
                              )}
                            </span>
                            <span className="block text-[11px] text-slate-400">{sec.description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          {isSuper && <p className="text-[11px] text-slate-500">Super Admin always keeps all section permissions.</p>}
        </div>

        {error && <p className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {role ? 'Save role' : 'Create role'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

const StaffDialog: React.FC<{
  open: boolean;
  staff: AdminStaffDto | null;
  roles: AdminRoleDto[];
  onClose: () => void;
}> = ({ open, staff, roles, onClose }) => {
  const act = useAction();
  const { setAdminKey } = useAdminContext();
  const lockedOwner = !!staff?.isOwner;
  const [loginId, setLoginId] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState('super-admin');
  const [status, setStatus] = useState<'active' | 'blocked'>('active');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setLoginId(staff?.loginId ?? '');
    setUsername(staff?.username ?? '');
    setEmail(staff?.email ?? '');
    setPassword('');
    setRoleId(staff?.roleId ?? roles[0]?.id ?? 'super-admin');
    setStatus(staff?.status ?? 'active');
    setError(null);
  }, [open, staff, roles]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const err = await act(async (k) => {
      const res = await adminAuthApi.saveStaff(
        {
          ...(staff ? { id: staff.id } : {}),
          loginId: loginId.trim(),
          username: username.trim() || loginId.trim(),
          email: email.trim(),
          roleId,
          status,
          ...(password ? { password } : {}),
        },
        k
      );
      // Changing your own password ends the old session: switch to the new one the server issued.
      if (res.token) setAdminKey(res.token);
    });
    setBusy(false);
    if (err) setError(err);
    else onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} title={staff ? `Edit staff · ${staff.username}` : 'Create admin login'}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Login ID" hint="Used with password on the unified login link">
          <input
            required
            value={loginId}
            onChange={(e) => setLoginId(e.target.value.toLowerCase().replace(/[^a-z0-9._@-]/g, ''))}
            placeholder="e.g. finance01"
            className={inputCls}
            autoComplete="off"
          />
        </Field>
        <Field label="Display name">
          <input required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. Rahim (Finance)" className={inputCls} />
        </Field>
        <Field label="Email (optional)" hint="Staff can also sign in with this email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="staff@example.com" className={inputCls} />
        </Field>
        <Field label="Assigned role" hint={lockedOwner ? 'The Main Admin always keeps Super Admin' : undefined}>
          <select value={roleId} disabled={lockedOwner} onChange={(e) => setRoleId(e.target.value)} className={inputCls}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.permissions.length} sections)
              </option>
            ))}
          </select>
        </Field>
        <Field label={staff ? 'New password' : 'Password'} hint={staff ? 'Leave blank to keep current password' : 'At least 6 characters'}>
          <input
            type="text"
            required={!staff}
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={staff ? '••••••' : 'At least 6 characters'}
            className={inputCls}
            autoComplete="new-password"
          />
        </Field>
        <Field label="Status">
          <select
            value={status}
            disabled={lockedOwner}
            onChange={(e) => setStatus(e.target.value as 'active' | 'blocked')}
            className={inputCls}
          >
            <option value="active">Active</option>
            <option value="blocked">Blocked</option>
          </select>
        </Field>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {staff ? 'Save changes' : 'Create admin'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

/** Change your own login ID, email, display name and password (asks for the current password). */
const MyLoginDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const act = useAction();
  const { adminIdentity, setAdminKey, setAdminIdentity } = useAdminContext();
  const [loginId, setLoginId] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  React.useEffect(() => {
    if (!open) return;
    setLoginId(adminIdentity?.loginId ?? '');
    setUsername(adminIdentity?.username ?? '');
    setEmail(adminIdentity?.email ?? '');
    setCurrentPassword('');
    setNewPassword('');
    setConfirm('');
    setError(null);
    setSaved(false);
  }, [open, adminIdentity]);

  if (!open || !adminIdentity) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword && newPassword !== confirm) {
      setError('The new passwords do not match');
      return;
    }
    setBusy(true);
    setError(null);
    const err = await act(async (k) => {
      const res = await adminAuthApi.updateMe(
        {
          currentPassword,
          loginId: loginId.trim(),
          email: email.trim(),
          username: username.trim() || loginId.trim(),
          ...(newPassword ? { newPassword } : {}),
        },
        k
      );
      setAdminIdentity({ ...adminIdentity, loginId: res.staff.loginId, email: res.staff.email, username: res.staff.username });
      if (res.token) setAdminKey(res.token);
    });
    setBusy(false);
    if (err) setError(err);
    else {
      setSaved(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="My login">
      <form onSubmit={submit} className="space-y-3">
        {adminIdentity.isOwner && (
          <p className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <Crown className="h-4 w-4 shrink-0" /> You are the Main Admin. Only you can change this account.
          </p>
        )}
        <Field label="Login ID" hint="You can sign in with this or your email">
          <input
            required
            value={loginId}
            onChange={(e) => setLoginId(e.target.value.toLowerCase().replace(/[^a-z0-9._@-]/g, ''))}
            className={inputCls}
            autoComplete="username"
          />
        </Field>
        <Field label="Email">
          <input type="email" required={adminIdentity.isOwner} value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Display name">
          <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} />
        </Field>
        <Field label="New password" hint="Leave blank to keep your current password">
          <input
            type="password"
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={inputCls}
            autoComplete="new-password"
          />
        </Field>
        {newPassword && (
          <Field label="Confirm new password">
            <input
              type="password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className={inputCls}
              autoComplete="new-password"
            />
          </Field>
        )}
        <Field label="Current password" hint="Required to save any change">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputCls}
            autoComplete="current-password"
          />
        </Field>
        {error && <p className="text-sm text-rose-300">{error}</p>}
        {saved && <p className="text-sm text-emerald-300">Saved. Use your new details next time you sign in.</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" onClick={onClose}>
            Close
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const RolesPage: React.FC = () => {
  const { adminIdentity } = useAdminContext();
  const { data, error, loading, reload } = useAdmin(adminAuthApi.roles, 30_000);
  const act = useAction();
  const [tab, setTab] = useState<'roles' | 'staff'>('roles');
  const [roleDialog, setRoleDialog] = useState<{ open: boolean; role: AdminRoleDto | null }>({ open: false, role: null });
  const [staffDialog, setStaffDialog] = useState<{ open: boolean; staff: AdminStaffDto | null }>({ open: false, staff: null });
  const [myLoginOpen, setMyLoginOpen] = useState(false);
  const canEditOwner = !!adminIdentity && (adminIdentity.isOwner || adminIdentity.isMaster);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [q, setQ] = useState('');

  const portalLink = `${window.location.origin}${window.location.pathname}#/portal`;

  const copyPortal = async () => {
    try {
      await navigator.clipboard.writeText(portalLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      window.prompt('Unified Control Login Link', portalLink);
    }
  };

  const roles = data?.roles ?? [];
  const staff = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.staff ?? []).filter(
      (s) => !needle || [s.loginId, s.username, s.email, s.roleName].some((v) => v?.toLowerCase().includes(needle))
    );
  }, [data, q]);

  const labelOf = useMemo(() => Object.fromEntries(ADMIN_SECTIONS_META.map((s) => [s.id, s.label])), []);

  const deleteRole = async (r: AdminRoleDto) => {
    if (!window.confirm(`Delete role "${r.name}"?`)) return;
    setActionError(await act((k) => adminAuthApi.deleteRole(r.id, k)));
  };

  const deleteStaff = async (s: AdminStaffDto) => {
    if (!window.confirm(`Delete admin account "${s.username}" (${s.loginId})?`)) return;
    setActionError(await act((k) => adminAuthApi.deleteStaff(s.id, k)));
  };

  const toggleStaffStatus = async (s: AdminStaffDto) => {
    const next = s.status === 'blocked' ? 'active' : 'blocked';
    setActionError(
      await act((k) =>
        adminAuthApi.saveStaff(
          { id: s.id, loginId: s.loginId, username: s.username, email: s.email, roleId: s.roleId, status: next },
          k
        )
      )
    );
  };

  return (
    <>
      <PageHeader
        title="Roles & Staff Access"
        sub="Create custom roles with section permission checkmarks and manage Admin logins"
        actions={
          <>
            <Button variant="primary" onClick={() => setRoleDialog({ open: true, role: null })}>
              <Plus className="h-4 w-4" /> New role
            </Button>
            <Button onClick={() => setStaffDialog({ open: true, staff: null })}>
              <UserCog className="h-4 w-4" /> New admin user
            </Button>
            {adminIdentity && !adminIdentity.isMaster && (
              <Button onClick={() => setMyLoginOpen(true)}>
                <KeyRound className="h-4 w-4" /> My login
              </Button>
            )}
            <RefreshButton loading={loading} onClick={reload} />
          </>
        }
      />

      {/* Unified Login Link Banner */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-300">
            <Link2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-amber-200">Unified Admin &amp; Agent Login Link</p>
            <p className="truncate font-mono text-xs text-slate-300">{portalLink}</p>
          </div>
        </div>
        <Button size="sm" variant="primary" onClick={copyPortal}>
          <Copy className="h-3.5 w-3.5" /> {copiedLink ? 'Copied' : 'Copy login link'}
        </Button>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      {actionError && <ErrorNote>{actionError}</ErrorNote>}

      {!data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Total Roles" value={roles.length} icon={<Shield className="h-4 w-4" />} tone="amber" />
            <Stat label="Admin Accounts" value={data.staff.length} icon={<Users className="h-4 w-4" />} tone="blue" />
            <Stat
              label="Active Staff"
              value={data.staff.filter((s) => s.status === 'active').length}
              icon={<ShieldCheck className="h-4 w-4" />}
              tone="green"
            />
            <Stat
              label="Total Sections"
              value={ADMIN_SECTIONS_META.length}
              icon={<Check className="h-4 w-4" />}
              tone="violet"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { id: 'roles', label: `Roles (${roles.length})` },
                { id: 'staff', label: `Admin Users (${data.staff.length})` },
              ]}
            />
            {tab === 'staff' && (
              <label className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ID, name, email or role" className={`${inputCls} pl-9`} />
              </label>
            )}
          </div>

          {tab === 'roles' ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {roles.map((r) => (
                <Card
                  key={r.id}
                  title={
                    <span className="flex items-center gap-2">
                      <Shield className="h-4 w-4 text-amber-300" />
                      <span>{r.name}</span>
                      {r.isSystem && <Badge tone="amber">System</Badge>}
                    </span>
                  }
                  actions={
                    <div className="flex items-center gap-1.5">
                      <Badge tone="blue">{r.staffCount ?? 0} staff</Badge>
                      <Button size="sm" onClick={() => setRoleDialog({ open: true, role: r })}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      {!r.isSystem && (
                        <Button size="sm" variant="dangerGhost" onClick={() => deleteRole(r)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  }
                >
                  {r.description && <p className="mb-3 text-xs text-slate-400">{r.description}</p>}
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Permitted sections ({r.permissions.length} / {ADMIN_SECTIONS_META.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {ADMIN_SECTIONS_META.map((sec) => {
                      const on = r.permissions.includes(sec.id);
                      return (
                        <span
                          key={sec.id}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            on
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-800 bg-slate-950/60 text-slate-600 line-through'
                          }`}
                        >
                          {on && <Check className="h-3 w-3" />}
                          {labelOf[sec.id] ?? sec.id}
                        </span>
                      );
                    })}
                  </div>
                </Card>
              ))}
            </div>
          ) : staff.length === 0 ? (
            <Card>
              <Empty>No admin staff accounts yet. Click &ldquo;New admin user&rdquo; to create a login.</Empty>
            </Card>
          ) : (
            <Card pad={false}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead className="border-b border-slate-800 text-xs text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Admin User</th>
                      <th className="px-3 py-3 font-medium">Login ID</th>
                      <th className="px-3 py-3 font-medium">Role</th>
                      <th className="px-3 py-3 font-medium">Status</th>
                      <th className="px-3 py-3 font-medium">Last login</th>
                      <th className="px-4 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {staff.map((s) => {
                      const isSelf = adminIdentity?.id === s.id;
                      return (
                        <tr key={s.id} className="hover:bg-slate-800/30">
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-white">
                              {s.username} {s.isOwner && <Badge tone="violet">Main Admin</Badge>}{' '}
                              {isSelf && <Badge tone="amber">You</Badge>}
                            </p>
                            <p className="text-xs text-slate-500">{s.email || '—'}</p>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-xs text-amber-300">{s.loginId}</td>
                          <td className="px-3 py-2.5">
                            <Badge tone="blue">{s.roleName}</Badge>
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge tone={s.status === 'blocked' ? 'red' : 'green'}>{s.status}</Badge>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-400">{s.lastLoginAt ? ago(s.lastLoginAt) : 'Never'}</td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex gap-1.5">
                              {(!s.isOwner || canEditOwner) && (
                                <Button size="sm" onClick={() => setStaffDialog({ open: true, staff: s })}>
                                  Edit
                                </Button>
                              )}
                              {!isSelf && !s.isOwner && (
                                <>
                                  <Button size="sm" onClick={() => toggleStaffStatus(s)}>
                                    {s.status === 'blocked' ? <ShieldCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
                                  </Button>
                                  <Button size="sm" variant="dangerGhost" onClick={() => deleteStaff(s)}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      <MyLoginDialog open={myLoginOpen} onClose={() => setMyLoginOpen(false)} />
      <RoleDialog open={roleDialog.open} role={roleDialog.role} onClose={() => setRoleDialog({ open: false, role: null })} />
      <StaffDialog
        open={staffDialog.open}
        staff={staffDialog.staff}
        roles={roles}
        onClose={() => setStaffDialog({ open: false, staff: null })}
      />
    </>
  );
};
