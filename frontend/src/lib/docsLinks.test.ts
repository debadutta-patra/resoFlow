import { describe, expect, it } from 'vitest';
import { docsHref, docsPageForPath } from './docsLinks';

describe('docsHref', () => {
  it('builds a /docs path with a trailing slash', () => {
    expect(docsHref('user-guide/methods')).toBe('/docs/user-guide/methods/');
    expect(docsHref('user-guide/methods/')).toBe('/docs/user-guide/methods/');
    expect(docsHref('/user-guide/methods/')).toBe('/docs/user-guide/methods/');
  });

  it('points at the site root for an empty page', () => {
    expect(docsHref('')).toBe('/docs/');
    expect(docsHref('/')).toBe('/docs/');
  });
});

describe('docsPageForPath', () => {
  it.each([
    ['/dashboard', 'user-guide/dashboard'],
    ['/', 'user-guide/dashboard'],
    ['/admin', 'administration/users-and-approvals'],
    ['/login', 'user-guide/accounts'],
    ['/projects/p1', 'user-guide/projects-and-spectra'],
    ['/projects/p1/spectra/s1', 'user-guide/peak-fitting'],
    ['/projects/p1/structure', 'user-guide/structure-viewer'],
    ['/projects/p1/processing', 'user-guide/raw-data-processing'],
    ['/projects/p1/processing/r1', 'user-guide/raw-data-processing'],
    ['/projects/p1/analysis/a1/report', 'user-guide/reports-and-export'],
    ['/projects/p1/analysis/a1', 'user-guide/'],
  ])('%s → %s', (path, page) => {
    expect(docsPageForPath(path)).toBe(page);
  });

  it('falls back to the site home for an unknown route', () => {
    expect(docsHref(docsPageForPath('/somewhere/new'))).toBe('/docs/');
  });
});
