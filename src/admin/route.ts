/**
 * Where the admin panel lives. Deliberately not `/admin`: the panel is served at `#/<ADMIN_PATH>`
 * (and `/<ADMIN_PATH>` via the Vercel rewrite). Override with VITE_ADMIN_PATH at build time; if you
 * do, update the matching rewrite in vercel.json too.
 */
export const ADMIN_PATH = (import.meta.env.VITE_ADMIN_PATH || 'piko-hq-7x9k').replace(/^\/+|\/+$/g, '');

/** Hash for an admin section, e.g. `#/piko-hq-7x9k/overview`. */
export const adminHash = (section: string) => `#/${ADMIN_PATH}/${section}`;

/** True when the current URL (hash or path) points at the admin panel. */
export const isAdminUrl = () => {
  const hashPath = window.location.hash.replace(/^#\/?/, '').split(/[/?]/)[0];
  const pathPart = window.location.pathname.replace(/^\/+/, '').split('/')[0];
  return hashPath === ADMIN_PATH || pathPart === ADMIN_PATH;
};
