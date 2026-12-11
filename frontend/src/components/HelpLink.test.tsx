// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HelpLink from './HelpLink';

const link = () => screen.getByRole('link', { name: /open the documentation/i });

const renderAt = (path: string, page?: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <HelpLink page={page} />
    </MemoryRouter>
  );

afterEach(cleanup);

describe('HelpLink', () => {
  it('links to the page for the current route', () => {
    renderAt('/projects/p1/spectra/s1');
    expect(link().getAttribute('href')).toBe('/docs/user-guide/peak-fitting/');
    expect(link().getAttribute('target')).toBe('_blank');
    expect(link().getAttribute('rel')).toContain('noopener');
  });

  it('takes an explicit page', () => {
    renderAt('/dashboard', 'user-guide/methods');
    expect(link().getAttribute('href')).toBe('/docs/user-guide/methods/');
  });

  it('falls back to the docs home for an unknown route', () => {
    renderAt('/nowhere');
    expect(link().getAttribute('href')).toBe('/docs/');
  });
});
