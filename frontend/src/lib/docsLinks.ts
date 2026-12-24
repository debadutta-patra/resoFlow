/**
 * Where a screen's help lives in the documentation site.
 *
 * In an installed deployment the site is served at /docs by the same web
 * container (see containers/Containerfile.web), so a relative link works with
 * no network access. The page paths match the published nav; a wrong one shows
 * the site's 404 page, so keep them in step with zensical.toml.
 */

const DOCS_BASE = '/docs';

/** Absolute path of a documentation page, for links opened in a new tab. */
export function docsHref(page: string): string {
  const clean = page.replace(/^\/+|\/+$/g, '');
  return clean ? `${DOCS_BASE}/${clean}/` : `${DOCS_BASE}/`;
}

/**
 * The help page for a running app route, or the site's home page when the
 * route has no dedicated page (for example an analysis whose family is only
 * known from its data).
 */
export function docsPageForPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/dashboard' || path === '/') return 'user-guide/dashboard';
  if (path.startsWith('/admin')) return 'administration/users-and-approvals';
  if (path.startsWith('/login') || path.startsWith('/register')) return 'user-guide/accounts';
  if (/^\/projects\/[^/]+\/structure/.test(path)) return 'user-guide/structure-viewer';
  if (/^\/projects\/[^/]+\/processing/.test(path)) return 'user-guide/raw-data-processing';
  if (/^\/projects\/[^/]+\/spectra\//.test(path)) return 'user-guide/peak-fitting';
  if (/^\/projects\/[^/]+\/analysis\/[^/]+\/report/.test(path)) return 'user-guide/reports-and-export';
  if (/^\/projects\/[^/]+\/analysis\//.test(path)) return 'user-guide/';
  if (/^\/projects\/[^/]+$/.test(path)) return 'user-guide/projects-and-spectra';
  return '';
}
