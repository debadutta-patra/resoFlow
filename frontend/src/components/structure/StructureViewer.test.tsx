/**
 * @vitest-environment jsdom
 *
 * Linked selection across the three views.
 *
 * Mol* itself is mocked: what matters here is that a pick in the 3D view reaches
 * the table, a hover reaches the table, and a table click frames the residue in
 * the viewer.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Everything the mock factories need must be hoisted: vi.mock calls run before
// the module body, so they cannot reference ordinary imports or consts.
const h = vi.hoisted(() => {
  const focusResidue = vi.fn();

  const residues = [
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
    {
      nmr_key: '23N',
      nmr_res_num: 23,
      nmr_symbol: 'T',
      chain: 'A',
      struct_res_num: 23,
      struct_ins_code: '',
      struct_res_name: 'THR',
      nmr_res_name: 'T',
      value: -4.232,
      error: 0.037,
      has_data: true,
      status: 'ok',
      type_match: true,
      scope: 'per_residue',
      probe: 'N',
      struct_auth_res_num: 23,
      struct_label_res_num: null,
    },
  ];

  const source = {
    analysis_uuid: 'an-1',
    name: 'CEST',
    analysis_type: '15N-CEST',
    status: 'COMPLETED',
    steps: [{ name: 'STEP1', is_primary: true, residue_count: 2 }],
    fit_mode: 'global',
  };

  const metric = {
    key: 'dw_ab',
    label: 'Δω_AB',
    unit: 'ppm',
    scope: 'per_residue',
    signed: true,
    sign_defined: true,
    is_default: true,
    step_specific: false,
  };

  return { focusResidue, residues, source, metric, comparisonKey: null as string | null, settingsError: null as string | null, loadSettings: vi.fn() };
});

vi.mock('./Structure3D', () => ({
  Structure3D: (props: {
    mappedResidues: typeof h.residues;
    onResidueClick?: (residue: unknown) => void;
    onResidueHover?: (residue: unknown) => void;
    onReady?: (handle: unknown) => void;
  }) => {
    props.onReady?.({ focusResidue: h.focusResidue, exportPNG: async () => null });
    return (
      <div data-testid="mock-3d">
        <button onClick={() => props.onResidueClick?.(props.mappedResidues[0])}>
          pick-first
        </button>
        <button onClick={() => props.onResidueHover?.(props.mappedResidues[1])}>
          hover-second
        </button>
        <button onClick={() => props.onResidueClick?.(null)}>click-background</button>
      </div>
    );
  },
  default: {},
}));

vi.mock('./MetricBarChart', () => ({
  MetricBarChart: () => <div data-testid="mock-chart" />,
  default: {},
}));

vi.mock('../../hooks/useStructureViewer', () => ({
  useStructureViewer: () => ({
    structureFiles: [
      {
        filename: '9jmt.cif',
        path: 'structures/9jmt.cif',
        format: 'cif',
        size: 10,
        uploaded_at: '',
        source: 'rcsb',
        source_id: '9JMT',
      },
    ],
    selectedStructureFile: 'structures/9jmt.cif',
    chains: [
      {
        id: 'A',
        residue_count: 2,
        auth_range: [14, 23],
        label_range: [],
        has_label_numbering: false,
      },
    ],
    hasLabelNumbering: false,
    models: [],
    uploadStructureFile: vi.fn(),
    fetchStructureFile: vi.fn(),
    deleteStructureFile: vi.fn(),
    setSelectedStructureFile: vi.fn(),
    sources: [h.source],
    selectedSource: h.source,
    selectedStep: 'STEP1',
    setSelectedSource: vi.fn(),
    setSelectedStep: vi.fn(),
    metrics: [h.metric, { ...h.metric, key: 'pb', label: 'pB', unit: '%', signed: false }],
    selectedMetric: h.metric,
    setSelectedMetric: vi.fn(),
    mappedResidues: h.residues,
    comparisonMetricKey: h.comparisonKey,
    comparisonMetric: h.comparisonKey
      ? { ...h.metric, key: h.comparisonKey, label: 'pB', unit: '%' }
      : null,
    comparisonResidues: h.residues,
    setComparisonMetricKey: vi.fn(),
    matchReport: {
      total_nmr: 2,
      total_struct: 2,
      matched: 2,
      type_matches: 2,
      offset_used: 0,
      chain: 'A',
      all_chains: false,
      unmatched_nmr: [],
      unmatched_struct: [],
      numbering: 'auth',
      numbering_fallback: false,
    },
    isAutoOffsetting: false,
    error: null,
    settings: {
      structure_file: 'structures/9jmt.cif',
      analysis_uuid: 'an-1',
      step: 'STEP1',
      metric_key: 'dw_ab',
      chain: 'A',
      numbering: 'auth',
      offset: 0,
      all_chains: false,
      scale: 'linear',
      range_mode: 'auto',
      manual_min: null,
      manual_max: null,
      palette: 'viridis',
      reverse: false,
      no_data_style: 'thin_grey',
      use_abs_for_thickness: true,
      color_by_signed_value: true,
      transform: 'signed',
    },
    viewSpec: {
      version: 1,
      structure: {
        file: 'structures/9jmt.cif',
        numbering: 'auth',
        chains: ['A'],
        offset: 0,
        map_all_chains: false,
      },
      metric: { analysis_uuid: 'an-1', step: 'STEP1', name: 'dw_ab', transform: 'signed' },
      color: {
        palette: 'viridis',
        range: { mode: 'auto', min: null, max: null },
        reverse: false,
        scale: 'linear',
        no_data_style: 'thin_grey',
        no_data: '#bbbbbb',
        failed: '#d97706',
        missing: '#ef4444',
      },
      representation: {
        base: 'putty',
        data_mode: 'width_and_color',
        probe_spheres: false,
        sphere_scale: 1,
        show_sidechains: false,
      },
      highlight: { threshold: null, label_residues: false },
      scene: { background: 'theme', ortho: false, outline: false, legend: true, camera: null },
    },
    savedViews: [],
    isSettingsLoaded: true,
    loadMapping: vi.fn(),
    setOffset: vi.fn(),
    setChain: vi.fn(),
    setNumbering: vi.fn(),
    setModel: vi.fn(),
    setAllChains: vi.fn(),
    autoDetectOffset: vi.fn(),
    setScale: vi.fn(),
    setRangeMode: vi.fn(),
    setManualRange: vi.fn(),
    setPalette: vi.fn(),
    setReverse: vi.fn(),
    setNoDataStyle: vi.fn(),
    setTransform: vi.fn(),
    setRepresentation: vi.fn(),
    setScene: vi.fn(),
    saveCurrentView: vi.fn(),
    applySavedView: vi.fn(),
    deleteSavedView: vi.fn(),
    resetViewSpec: vi.fn(),
    settingsError: h.settingsError,
    loadSettings: h.loadSettings,
    saveSettings: vi.fn(),
    exportPyMOL: vi.fn(),
    exportChimeraX: vi.fn(),
    exportCSV: vi.fn(),
    exportPNG: vi.fn(),
    reset: vi.fn(),
  }),
}));

import { StructureViewer } from './StructureViewer';

function renderViewer() {
  // The hover card renders a router Link, so the viewer needs a router context.
  return render(
    <MemoryRouter>
      <StructureViewer projectUuid="p1" />
    </MemoryRouter>
  );
}

function selectedRow(key: string): HTMLElement {
  // The hover card also shows the NMR key, so scope the query to the table.
  return within(screen.getByRole('table')).getByText(key).closest('tr') as HTMLElement;
}

beforeEach(() => h.focusResidue.mockClear());
afterEach(cleanup);

describe('linked selection', () => {
  it('selects a residue in the table when it is picked in 3D', async () => {
    renderViewer();
    const pick = await screen.findByText('pick-first');

    expect(selectedRow('14N').getAttribute('data-selected')).toBe('false');

    fireEvent.click(pick);

    expect(selectedRow('14N').getAttribute('data-selected')).toBe('true');
    expect(selectedRow('23N').getAttribute('data-selected')).toBe('false');
  });

  it('clears the selection when the background is clicked', async () => {
    renderViewer();
    const pick = await screen.findByText('pick-first');

    fireEvent.click(pick);
    fireEvent.click(screen.getByText('click-background'));

    expect(selectedRow('14N').getAttribute('data-selected')).toBe('false');
  });

  it('highlights the residue hovered in 3D', async () => {
    renderViewer();

    fireEvent.click(await screen.findByText('hover-second'));

    expect(selectedRow('23N').getAttribute('data-selected')).toBe('false');
    expect(selectedRow('23N').className).toContain('bg-blue-50');
  });

  it('frames a residue in 3D when its table row is clicked', async () => {
    renderViewer();
    await screen.findByText('pick-first');

    fireEvent.click(within(screen.getByRole('table')).getByText('23N'));

    expect(h.focusResidue).toHaveBeenCalledTimes(1);
    expect((h.focusResidue.mock.calls[0][0] as { nmr_key: string }).nmr_key).toBe('23N');
    expect(selectedRow('23N').getAttribute('data-selected')).toBe('true');
  });
});

describe('comparison pane', () => {
  afterEach(() => {
    h.comparisonKey = null;
  });

  it('renders one viewer when comparison is off', async () => {
    renderViewer();
    await screen.findByTestId('mock-3d');
    expect(screen.getAllByTestId('mock-3d')).toHaveLength(1);
  });

  it('renders a second viewer for the comparison metric', async () => {
    h.comparisonKey = 'pb';
    renderViewer();

    const panes = await screen.findAllByTestId('mock-3d');
    expect(panes).toHaveLength(2);
    // Each pane is labelled with its metric.
    expect(screen.getAllByTestId('pane-label').map(el => el.textContent)).toEqual([
      'Δω_AB',
      'pB',
    ]);
  });
});

describe('a view that could not be loaded', () => {
  afterEach(() => {
    h.settingsError = null;
  });

  it('is reported with a button that loads it again', () => {
    h.settingsError = 'The saved view could not be loaded.';
    renderViewer();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('The saved view could not be loaded.');
    expect(screen.queryByText(/No saved views yet/)).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Load again' }));
    expect(h.loadSettings).toHaveBeenCalledTimes(1);
  });

  it('shows no message otherwise', () => {
    renderViewer();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
