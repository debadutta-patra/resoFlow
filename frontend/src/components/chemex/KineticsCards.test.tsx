// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChemexResults } from '../../lib/chemexResults';
import { KineticsCards } from './KineticsCards';

const results = (global: ChemexResults['global']): ChemexResults => ({ fit_mode: 'global', global, residues: { '14N': {} } });

describe('KineticsCards', () => {
  afterEach(cleanup);

  it('shows one row without conditions for a fit with one set', () => {
    render(<KineticsCards results={results({ kex_ab: 380, 'kex_ab, t->25.0c': 380, chi2_red: 1.5 })} selectedStep="" />);
    expect(screen.getAllByText('k_ex (ab)')).toHaveLength(1);
    expect(screen.getByText('1.50')).toBeTruthy();
    expect(screen.queryByText(/°C/)).toBeNull();
  });

  it('shows the kinetics at every temperature, and the fit quality once', () => {
    render(
      <KineticsCards
        results={results({
          'kex_ab, t->25.0c': 310, 'kex_ab, t->25.0c_err': 51, 'kex_ab, t->35.0c': 452, 'kex_ab, t->35.0c_err': 54, chi2_red: 1.62,
        })}
        selectedStep=""
      />,
    );
    expect(within(screen.getByRole('region', { name: 'Kinetics at 25.0 °C' })).getByText(/310/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Kinetics at 35.0 °C' })).getByText(/452/)).toBeTruthy();
    expect(screen.getAllByText('1.62')).toHaveLength(1);
  });
});
