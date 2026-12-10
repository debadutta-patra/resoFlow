/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MappingControls } from './MappingControls';
import { DEFAULT_VIEWER_SETTINGS, type MappedResidue } from '../../lib/structureViewer';

afterEach(cleanup);

const RESIDUES: MappedResidue[] = [
  {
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
  },
];

function renderControls(overrides: Partial<React.ComponentProps<typeof MappingControls>> = {}) {
  const props: React.ComponentProps<typeof MappingControls> = {
    settings: { ...DEFAULT_VIEWER_SETTINGS, model: 0 },
    matchReport: null,
    chains: [
      { id: 'A', residue_count: 76, auth_range: [1, 76], label_range: [], has_label_numbering: false },
    ],
    hasLabelNumbering: false,
    models: [{ model: 0, atom_count: 100, residue_count: 76 }],
    residues: RESIDUES,
    onChainChange: vi.fn(),
    onNumberingChange: vi.fn(),
    onModelChange: vi.fn(),
    onOffsetChange: vi.fn(),
    onAllChainsChange: vi.fn(),
    onAutoOffset: vi.fn(),
    isAutoOffsetLoading: false,
    ...overrides,
  };
  render(<MappingControls {...props} />);
  return props;
}

describe('MappingControls model selector', () => {
  it('is hidden for a single-model file', () => {
    renderControls();
    expect(screen.queryByLabelText('Model')).toBeNull();
  });

  it('lists every model of an ensemble', () => {
    renderControls({
      models: [
        { model: 0, atom_count: 100, residue_count: 76 },
        { model: 1, atom_count: 100, residue_count: 76 },
        { model: 2, atom_count: 100, residue_count: 76 },
      ],
    });

    const select = screen.getByLabelText('Model') as HTMLSelectElement;
    expect(select.options).toHaveLength(3);
    expect(select.options[0].textContent).toContain('Model 1');
    // Says how many models there are, so the choice is not a surprise.
    expect(screen.getByText(/holds 3 models/i)).toBeTruthy();
  });

  it('reports the chosen model', () => {
    const props = renderControls({
      models: [
        { model: 0, atom_count: 100, residue_count: 76 },
        { model: 1, atom_count: 100, residue_count: 76 },
      ],
    });

    fireEvent.change(screen.getByLabelText('Model'), { target: { value: '1' } });
    expect(props.onModelChange).toHaveBeenCalledWith(1);
  });
});
