/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { SequenceTrack } from './SequenceTrack';
import { DEFAULT_VIEWER_SETTINGS, type MappedResidue } from '../../lib/structureViewer';

afterEach(cleanup);

function residue(overrides: Partial<MappedResidue>): MappedResidue {
  return {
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
    ...overrides,
  };
}

const RESIDUES = [
  residue({ struct_res_num: 14 }),
  residue({ struct_res_num: 15, nmr_key: '15N', status: 'failed', value: null }),
  residue({ struct_res_num: 17, nmr_key: '17N', status: 'no_data', value: null }),
];

const SETTINGS = { ...DEFAULT_VIEWER_SETTINGS, transform: 'signed' as const };

describe('SequenceTrack', () => {
  it('draws a cell per position, marking unassigned ones', () => {
    render(
      <SequenceTrack residues={RESIDUES} settings={SETTINGS} chain="A" chainAuthRange={[14, 18]} />
    );

    const cells = screen.getAllByRole('button');
    expect(cells).toHaveLength(5);
    expect(cells.map(c => c.getAttribute('data-state'))).toEqual([
      'ok',
      'failed',
      'unassigned',
      'no_data',
      'unassigned',
    ]);
  });

  it('colours fitted residues with the shared colour spec', () => {
    render(
      <SequenceTrack residues={RESIDUES} settings={SETTINGS} chain="A" chainAuthRange={[14, 15]} />
    );

    const [first, second] = screen.getAllByRole('button');
    // 6.523 is the top of a symmetric range, so it takes the ramp's high end.
    expect(first.style.backgroundColor).not.toBe('');
    // A failed residue uses the status colour, not the palette.
    expect(second.style.backgroundColor).not.toBe(first.style.backgroundColor);
  });

  it('reports hover and click with the residue behind the cell', () => {
    const onHover = vi.fn();
    const onClick = vi.fn();
    render(
      <SequenceTrack
        residues={RESIDUES}
        settings={SETTINGS}
        chain="A"
        chainAuthRange={[14, 15]}
        onHover={onHover}
        onClick={onClick}
      />
    );

    const [first] = screen.getAllByRole('button');
    fireEvent.mouseEnter(first);
    expect(onHover).toHaveBeenCalledWith(expect.objectContaining({ nmr_key: '14N' }));

    fireEvent.click(first);
    expect(onClick).toHaveBeenCalledWith(expect.objectContaining({ nmr_key: '14N' }));
  });

  it('passes null for an unassigned cell', () => {
    const onHover = vi.fn();
    render(
      <SequenceTrack
        residues={RESIDUES}
        settings={SETTINGS}
        chain="A"
        chainAuthRange={[16, 16]}
        onHover={onHover}
      />
    );

    fireEvent.mouseEnter(screen.getAllByRole('button')[0]);
    expect(onHover).toHaveBeenCalledWith(null);
  });

  it('marks the selected residue', () => {
    render(
      <SequenceTrack
        residues={RESIDUES}
        settings={SETTINGS}
        chain="A"
        chainAuthRange={[14, 15]}
        selectedResidue={RESIDUES[1]}
      />
    );

    const cells = screen.getAllByRole('button');
    expect(cells[1].getAttribute('data-selected')).toBe('true');
    expect(cells[0].getAttribute('data-selected')).toBe('false');
  });

  it('renders nothing when the chain has no range', () => {
    const { container } = render(
      <SequenceTrack residues={RESIDUES} settings={SETTINGS} chain="B" />
    );
    expect(container.firstChild).toBeNull();
  });
});
