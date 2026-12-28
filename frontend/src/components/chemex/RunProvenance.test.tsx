// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunProvenance } from './RunProvenance';

const open = { showProvenance: true, setShowProvenance: vi.fn() };
const text = () => document.body.textContent;

describe('RunProvenance', () => {
  afterEach(cleanup);

  it('shows the version, date, command and seeds ChemEx recorded', () => {
    render(
      <RunProvenance
        view={open}
        provenance={{
          created_at_utc: '2026-11-10T06:12:14.678917Z',
          chemex_version: '2026.9.2',
          arguments: ['chemex', 'fit', '-o', '/data/my run/Output'],
          root_seeds: { 'STEP1 MC': '18446744073709551615' },
        }}
      />,
    );
    expect(text()).toContain('ChemEx Version: 2026.9.2');
    expect(text()).toContain(new Date('2026-11-10T06:12:14.678917Z').toLocaleString());
    expect(text()).toContain("chemex fit -o '/data/my run/Output'");
    expect(text()).toContain('STEP1 MC: 18446744073709551615');
  });

  it('says so when something was not recorded, and makes nothing up', () => {
    render(<RunProvenance view={open} provenance={{}} />);
    expect(screen.getAllByText('not recorded', { exact: false })).toHaveLength(3);
    expect(text()).not.toMatch(/20\d\d|chemex fit|Seeds/);
  });
});
