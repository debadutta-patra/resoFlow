/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ResidueHoverCard } from './ResidueHoverCard';
import type { MappedResidue } from '../../lib/structureViewer';

afterEach(cleanup);

const BASE: MappedResidue = {
  nmr_key: '14N',
  nmr_res_num: 14,
  nmr_symbol: 'C',
  chain: 'A',
  struct_res_num: 14,
  struct_ins_code: '',
  struct_res_name: 'CYS',
  nmr_res_name: 'C',
  value: 6.523,
  error: 0.041,
  has_data: true,
  status: 'ok',
  type_match: true,
  scope: 'per_residue',
  probe: 'N',
  struct_auth_res_num: 14,
  struct_label_res_num: null,
};

function renderCard(residue: MappedResidue, analysisHref: string | null = '/projects/p/analysis/a') {
  return render(
    <MemoryRouter>
      <ResidueHoverCard
        residue={residue}
        metricLabel="Δω_AB"
        metricUnit="ppm"
        analysisHref={analysisHref}
        hovered
      />
    </MemoryRouter>
  );
}

describe('ResidueHoverCard', () => {
  it('shows the value with its error, the status and the probe', () => {
    renderCard(BASE);

    expect(screen.getByText('14N')).toBeTruthy();
    expect(screen.getByText(/6\.523 ± 0\.041 ppm/)).toBeTruthy();
    expect(screen.getByText('Fitted')).toBeTruthy();
    expect(screen.getByText('probe N')).toBeTruthy();
    // Residue identity: name, chain and number.
    expect(screen.getByText(/CYS · chain A 14/)).toBeTruthy();
  });

  it('links to the analysis that produced the value', () => {
    renderCard(BASE);
    const link = screen.getByRole('link', { name: /Open analysis/ }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/projects/p/analysis/a');
  });

  it('omits the link when no source is selected', () => {
    renderCard(BASE, null);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('explains a residue with no value instead of showing 0', () => {
    renderCard({ ...BASE, status: 'failed', value: null, error: null, has_data: false });
    expect(screen.getByText('Fit failed')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('labels a residue missing from the structure', () => {
    renderCard({ ...BASE, status: 'missing', value: null, struct_res_name: 'UNK', has_data: false });
    expect(screen.getByText('Missing from structure')).toBeTruthy();
  });

  it('drops the unit when the metric has none', () => {
    render(
      <MemoryRouter>
        <ResidueHoverCard
          residue={{ ...BASE, value: 0.85, error: null }}
          metricLabel="red-χ²"
          metricUnit=""
          analysisHref={null}
          hovered={false}
        />
      </MemoryRouter>
    );
    expect(screen.getByText('0.850')).toBeTruthy();
  });
});
