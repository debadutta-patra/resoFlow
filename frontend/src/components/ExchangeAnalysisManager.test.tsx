/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { within } from '@testing-library/react';
import { ExchangeAnalysisManager } from './ExchangeAnalysisManager';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn().mockResolvedValue({ data: {} }),
    post: vi.fn().mockResolvedValue({ data: { status: 'success' } }),
    put: vi.fn().mockResolvedValue({ data: { status: 'success' } }),
  },
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
  useLocation: () => ({ key: 'default', pathname: '/' }),
}));

vi.mock('../context/RunsContext', () => ({
  useOptionalUserRuns: () => ({ refreshRuns: vi.fn() }),
}));

vi.mock('../context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', setTheme: vi.fn() }),
  ThemeProvider: ({ children }: any) => <div>{children}</div>,
}));

vi.mock('./Plot', () => ({
  default: ({ onClick, layout }: any) => (
    <div
      data-testid="mock-plot"
      data-xaxis-title={layout?.xaxis?.title}
      data-xaxis-range={JSON.stringify(layout?.xaxis?.range)}
      onClick={() => onClick && onClick({ points: [{ x: 120.5 }] })}
    />
  ),
  PLOT_COLORS: { primary: '#2563eb', secondary: '#9333ea' },
}));

/** Route a mocked GET of the saved exchange config; other GETs resolve empty. */
const mockExchangeConfig = (api: any, data: any) =>
  (api.get as any).mockImplementation((url: string) =>
    Promise.resolve({ data: url.endsWith('/exchange/config') ? data : {} })
  );

/** A label whose Greek symbol has an element of its own. */
const whole = (text: string) => (_: string, element: Element | null) => element?.textContent === text && element.firstElementChild?.children.length === 0;

describe('ExchangeAnalysisManager', () => {
  beforeEach(() => {
    window.alert = vi.fn();
  });

  afterEach(async () => {
    cleanup();
    vi.clearAllMocks();
    const api = (await import('../services/api')).default;
    (api.get as any).mockImplementation(() => Promise.resolve({ data: {} }));
  });

  const baseAnalysis = {
    id: 1,
    analysis_uuid: 'test-uuid-123',
    name: 'test_combined',
    analysis_type: 'EXCHANGE',
    status: 'SETUP',
    parameters: null,
  };

  it('detects CPMG and CEST spectra and allows toggling selection', () => {
    const spectra = [
      { id: 1, name: 'cpmg_rd_spec.ft2', experiment_type: 'CPMG-RD', b0: 600, b1: null, temperature: 298 },
      { id: 2, name: 'cpmg_plain.ft2', experiment_type: 'CPMG', b0: 800, b1: null, temperature: 298 },
      { id: 3, name: 'cest_spec.ft2', experiment_type: 'CEST', b0: 600, b1: 30, temperature: 298 },
    ];

    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={spectra}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.getByText('cpmg_rd_spec.ft2')).toBeDefined();
    expect(screen.getByText('cpmg_plain.ft2')).toBeDefined();
    expect(screen.getByText('cest_spec.ft2')).toBeDefined();

    // Checkboxes exist for the spectra
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes.length).toBe(3);

    fireEvent.click(checkboxes[0]);
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(true);
  });

  it('brings back the saved setup and generates with it', async () => {
    const api = (await import('../services/api')).default;
    const setup = {
      spectrum_ids: [1, 2],
      b1_distribution: { type: 'gaussian', scale: 0.2, res: 9 },
      filter_offsets: [[0, 40]],
      filter_offsets_by_spectrum: { 2: [[0, 77]] },
      filter_planes: [3],
      data_error: 'scatter',
      cpmg_data_error: 'file',
      cpmg_time_t2: 0.03,
      cpmg_carrier: 121.5,
    };
    mockExchangeConfig(api, setup);
    const spectra = [
      { id: 1, name: 'cpmg.ft2', experiment_type: 'CPMG', b0: 600, t_relax: 0.05 },
      { id: 2, name: 'cest.ft2', experiment_type: 'CEST', b0: 600, b1: 30 },
    ];
    render(<ExchangeAnalysisManager projectUuid="proj-123" analysis={baseAnalysis} availableSpectra={spectra} onUpdate={vi.fn()} />);

    expect(await screen.findByDisplayValue('0.03')).toBeDefined();
    expect(screen.getByDisplayValue('121.5')).toBeDefined();
    expect((screen.getByLabelText('Uncertainty Error Mode') as HTMLSelectElement).value).toBe('file');
    // The spectrum's own time, which is used in place of the one in the form.
    expect(screen.getByText('T-Relax: 0.05 s')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Generate Experiment Files' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(
      expect.stringContaining('/exchange/generate'),
      expect.objectContaining(setup)
    ));
  });

  it('handles empty or missing spectra gracefully', () => {
    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.getByText('No CPMG spectra in this project.')).toBeDefined();
    expect(screen.getByText('No CEST spectra in this project.')).toBeDefined();
  });

  it('calls exchange/generate endpoint when Generate Experiment Files is clicked', async () => {
    const api = (await import('../services/api')).default;
    (api.post as any).mockResolvedValueOnce({
      data: {
        status: 'success',
        experiments: [{ filename: 'cest_600MHz_30hz.toml', path: '/tmp/cest.toml', type: 'CEST', residue_count: 5 }],
        cest_profiles: [],
        cpmg_profiles: [],
      },
    });

    const spectra = [
      { id: 10, name: 'cest_sample.ft2', experiment_type: 'CEST', b0: 600, b1: 30, temperature: 298 },
    ];

    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={spectra}
        onUpdate={vi.fn()}
      />
    );

    // Select spectrum
    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);

    // Click Generate Experiment Files
    const genBtn = screen.getByText('Generate Experiment Files');
    fireEvent.click(genBtn);

    expect(api.post).toHaveBeenCalledWith(
      '/api/projects/proj-123/analysis/test-uuid-123/exchange/generate',
      expect.objectContaining({
        spectrum_ids: [10],
        model: '2st',
        cest_module_name: 'cest_15n',
        cpmg_module_name: 'cpmg_15n_ip',
      })
    );
  });

  it('navigates between all tabs: experiments, pick_cest, dispersion, parameters, methods, logs', async () => {
    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );
    await act(async () => {}); // the saved setup has answered

    // Click Pick CEST tab
    const pickCestBtn = screen.getByRole('button', { name: /Pick CEST/i });
    fireEvent.click(pickCestBtn);
    expect(screen.getByText(/No CEST Profiles Available/i)).toBeDefined();

    // Click Inspect Dispersion tab
    const dispersionBtn = screen.getByRole('button', { name: /Inspect Dispersion/i });
    fireEvent.click(dispersionBtn);
    expect(screen.getByText(/No CPMG Dispersion Profiles Available/i)).toBeDefined();

    // Click Parameters tab
    const paramsBtn = screen.getByRole('button', { name: /^Parameters/i });
    fireEvent.click(paramsBtn);
    expect(screen.getByText(/ChemEx Parameters Configuration/i)).toBeDefined();
    expect(screen.getByText(/Inherit from run/i)).toBeDefined();
    expect(screen.getByText(/Re-sync from Picks/i)).toBeDefined();
    expect(screen.getByText(/Generated parameters\.toml Preview/i)).toBeDefined();

    // Click Methods tab
    const methodsBtn = screen.getByRole('button', { name: /^Methods/i });
    fireEvent.click(methodsBtn);
    expect(screen.getByText(/ChemEx Method Configuration/i)).toBeDefined();
    expect(screen.getByText(/Templates/i)).toBeDefined();
    expect(screen.getByRole('region', { name: /Generated method\.toml/i })).toBeDefined();

    // Click Logs tab
    const logsBtn = screen.getByRole('button', { name: /^Logs/i });
    fireEvent.click(logsBtn);
    expect(screen.getByText(/No logs available yet/i)).toBeDefined();
  });

  it('calls exchange/run endpoint when Run ChemEx is clicked', async () => {
    const api = (await import('../services/api')).default;
    mockExchangeConfig(api, {
      generatedExperiments: [{ filename: 'exp1.toml', path: '/work/exp1.toml' }],
      spectrum_ids: [1],
    });

    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[{ id: 1, name: 'spec1.ft2', experiment_type: 'CPMG', b0: 600 }]}
        onUpdate={vi.fn()}
      />
    );

    // The button is there at once, but disabled until the saved setup has loaded.
    const runBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Run ChemEx' });
    await waitFor(() => expect(runBtn.disabled).toBe(false));
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith(
        '/api/projects/proj-123/analysis/test-uuid-123/exchange/run',
        expect.objectContaining({
          model: '2st',
        })
      );
    });
  });

  describe('keeps the parameters on the page when files are generated', () => {
    const user = (value: number) => ({ value, source: { kind: 'user' } });
    const savedParameters = { globals: { pb: user(0.05) }, residues: { G2N: { r1_a: user(1.5) } }, excludedResidues: [] };

    /** Open the Parameters tab, change something, generate, and come back to the tab. */
    const generateAfter = async (parameterConfig: any, change: () => void) => {
      const api = (await import('../services/api')).default;
      mockExchangeConfig(api, { spectrum_ids: [1], cpmg_time_t2: 0.03, parameter_config: parameterConfig });
      // The server answers with the parameters it has saved, and with the peak positions.
      (api.post as any).mockResolvedValue({ data: {
        experiments: [], cpmg_profiles: [], parameter_config: parameterConfig,
        cest_profiles: [{ residue: 'G2N', full_residue: 'G2N', cs_hsqc: 118.2, experiments: [] }],
      } });
      render(<ExchangeAnalysisManager projectUuid="proj-123" analysis={baseAnalysis} onUpdate={vi.fn()}
        availableSpectra={[{ id: 1, name: 'cpmg.ft2', experiment_type: 'CPMG', b0: 600 }]} />);
      await screen.findByDisplayValue('0.03');
      fireEvent.click(screen.getByRole('button', { name: /^Parameters/ }));
      change();
      fireEvent.click(screen.getByRole('button', { name: /^Experiments/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Generate Experiment Files' }));
      await screen.findByText(/generated successfully/);
      fireEvent.click(screen.getByRole('button', { name: /^Parameters/ }));
    };

    it('an edit that is not saved yet', async () => {
      await generateAfter(savedParameters, () => {
        const pb = screen.getByDisplayValue('0.05');
        fireEvent.change(pb, { target: { value: '0.077' } });
        fireEvent.blur(pb);
      });
      expect(screen.getByDisplayValue('0.077')).toBeDefined();
      expect(screen.queryByDisplayValue('0.05')).toBeNull();
      // The peak position is still filled in.
      expect(screen.getByDisplayValue('118.2')).toBeDefined();
    });

    it('text edited by hand', async () => {
      const text = '# mine\n[GLOBAL]\nPB = 0.09\n';
      await generateAfter({ ...savedParameters, rawOverride: text }, () => {});
      expect([...document.querySelectorAll('textarea')].map(t => t.value)).toContain(text);
    });
  });

  it('says after reopening whether the settings changed since the last run', async () => {
    const api = (await import('../services/api')).default;
    const spectra = [{ id: 1, name: 'cpmg.ft2', experiment_type: 'CPMG', b0: 600 }];
    const open = (config: any, status: string) => {
      cleanup();
      mockExchangeConfig(api, config);
      render(<ExchangeAnalysisManager projectUuid="proj-123" analysis={{ ...baseAnalysis, status }} availableSpectra={spectra} onUpdate={vi.fn()} />);
    };
    const setup = {
      spectrum_ids: [1],
      cpmg_time_t2: 0.03,
      generatedExperiments: [{ filename: 'exp1.toml', path: '/work/exp1.toml' }],
      parameter_config: { globals: { pb: { value: 0.03, source: { kind: 'user' } } }, residues: {}, excludedResidues: [] },
    };
    open(setup, 'SETUP');
    await screen.findByDisplayValue('0.03');
    fireEvent.click(screen.getByRole('button', { name: /Run ChemEx/i }));
    const runCall = () => (api.post as any).mock.calls.find(([url]: [string]) => url.endsWith('/exchange/run'));
    await waitFor(() => expect(runCall()).toBeDefined());
    const saved = { ...setup, ...runCall()[1] };
    expect(saved.last_run_hash).toBeTruthy();

    open(saved, 'COMPLETED');
    fireEvent.click(screen.getByRole('button', { name: /^Experiments/ }));
    await screen.findByDisplayValue('0.03');
    expect(screen.queryByText('Config changed since last run')).toBeNull();

    open({ ...saved, parameter_config: { ...saved.parameter_config, globals: { pb: { value: 0.08, source: { kind: 'user' } } } } }, 'COMPLETED');
    expect(await screen.findByText('Config changed since last run')).toBeDefined();
  });

  it('compares the settings with the restored run', async () => {
    const api = (await import('../services/api')).default;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    mockExchangeConfig(api, { spectrum_ids: [1], cpmg_time_t2: 0.03, last_run_hash: 'newer' });
    let restored = { last_run_hash: '', last_run_timestamp: '' };
    (api.post as any).mockImplementation(async () => ({ data: restored }));
    render(<ExchangeAnalysisManager projectUuid="proj-123" analysis={{ ...baseAnalysis, status: 'COMPLETED', has_backup: true } as any}
      availableSpectra={[{ id: 1, name: 'cpmg.ft2', experiment_type: 'CPMG', b0: 600 }]} onUpdate={vi.fn()} />);
    await screen.findByText('Config changed since last run');
    await new Promise(done => setTimeout(done, 500)); // the loaded setup counts as saved

    const restore = () => fireEvent.click(screen.getByRole('button', { name: 'Restore previous results' }));
    restore();
    await waitFor(() => expect(screen.queryByText('Config changed since last run')).toBeNull());
    restored = { last_run_hash: 'older', last_run_timestamp: 'before' };
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restore previous results' })).toHaveProperty('disabled', false));
    restore();
    expect(await screen.findByText('Config changed since last run')).toBeDefined();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true));
  });

  it('calls exchange/cancel endpoint when Stop Run is clicked during RUNNING status', async () => {
    const api = (await import('../services/api')).default;
    const runningAnalysis = {
      ...baseAnalysis,
      status: 'RUNNING',
    };

    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={runningAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );

    const stopBtn = screen.getByRole('button', { name: /Stop Run/i });
    fireEvent.click(stopBtn);

    expect(api.post).toHaveBeenCalledWith(
      '/api/projects/proj-123/analysis/test-uuid-123/exchange/cancel'
    );
  });

  describe('a run', () => {
    const URL = '/api/projects/proj-123/analysis/test-uuid-123';
    const onStatusChange = vi.fn();
    const onUpdate = vi.fn();
    let onServer: string;
    const open = async (status: string) => {
      onServer = status;
      const api = (await import('../services/api')).default;
      (api.get as any).mockImplementation(async (url: string) => ({
        data: url.endsWith('/exchange/logs') ? { logs: `log while ${onServer}`, status: onServer, progress: null }
          : url.endsWith('/results') ? { results: { residues: {}, step_order: [], steps: {} } }
          : url.endsWith('/exchange/config') ? { generatedExperiments: [{ filename: 'exp1.toml' }] } : {},
      }));
      render(<ExchangeAnalysisManager projectUuid="proj-123" analysis={{ ...baseAnalysis, status }} availableSpectra={[]}
        onStatusChange={onStatusChange} onUpdate={onUpdate} />);
      await pass(0);
      return api;
    };
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const asked = (api: any, end: string) => api.get.mock.calls.filter(([url]: [string]) => url === URL + end).length;
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('is followed to its end, and its results are shown', async () => {
      const api = await open('PENDING');
      onServer = 'RUNNING';
      await pass(2100);
      expect(screen.getAllByText('RUNNING').length).toBeGreaterThan(0);
      expect(asked(api, '/results')).toBe(0);
      onServer = 'COMPLETED';
      await pass(2100);
      expect(screen.getAllByText('COMPLETED').length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: /Stop Run/ })).toBeNull();
      expect(asked(api, '/results')).toBe(1);
      expect(onStatusChange).toHaveBeenLastCalledWith('COMPLETED');
      expect(onUpdate).toHaveBeenCalled();
      const looks = asked(api, '/exchange/logs');
      await pass(10000);
      expect(asked(api, '/exchange/logs')).toBeLessThanOrEqual(looks + 1); // one last look, then no more
    });

    it.each(['FAILED', 'CANCELLED'])('that ends as %s says so', async (end) => {
      await open('CANCELLING');
      onServer = end;
      await pass(2100);
      expect(screen.getAllByText(end).length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: 'Run ChemEx' })).toHaveProperty('disabled', false);
    });

    it('is cancelled when the stop returns, unless it had just ended', async () => {
      const api = await open('RUNNING');
      (api.post as any).mockResolvedValueOnce({ data: { message: 'Analysis is already in COMPLETED state', status: 'COMPLETED' } });
      onServer = 'COMPLETED';
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Stop Run/ })));
      expect(onStatusChange).not.toHaveBeenCalledWith('CANCELLED');
      await pass(2100);
      expect(screen.getAllByText('COMPLETED').length).toBeGreaterThan(0);

      cleanup();
      await open('RUNNING');
      (api.post as any).mockResolvedValueOnce({ data: { status: 'CANCELLED' } });
      onServer = 'CANCELLED';
      await act(async () => void fireEvent.click(screen.getByRole('button', { name: /Stop Run/ })));
      expect(screen.getAllByText('CANCELLED').length).toBeGreaterThan(0);
    });
  });

  it('calls exchange/config endpoint when Save Config is clicked', async () => {
    const api = (await import('../services/api')).default;
    const { container } = render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );

    // Save is disabled until something changed (baseline captured after loading the config).
    await new Promise(r => setTimeout(r, 500));
    const saveBtn = screen.getByRole('button', { name: /^Save/ }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    expect(screen.queryByTestId('unsaved-dot')).toBeNull();

    const intensity = Array.from(container.querySelectorAll('select')).find(sel => (sel as HTMLSelectElement).value === 'amp') as HTMLSelectElement; // amplitude is the default
    fireEvent.change(intensity, { target: { value: 'height' } });
    expect(screen.getByTestId('unsaved-dot')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Save \(unsaved changes\)/ }));

    expect(api.put).toHaveBeenCalledWith(
      '/api/projects/proj-123/analysis/test-uuid-123/exchange/config',
      expect.objectContaining({
        model: '2st',
        use_height: true,
        cest_module_name: 'cest_15n',
        cpmg_module_name: 'cpmg_15n_ip',
      })
    );
  });

  it('handles Pick CEST mode cycling and accept & next navigation', async () => {
    const api = (await import('../services/api')).default;
    const mockProfiles = [
      {
        residue: '15N',
        full_residue: 'ALA-15N',
        experiments: [
          {
            b1: '30',
            b1_actual: 30,
            b0: 600,
            carrier: 117.0,
            offsets: [0, 50, 100],
            intensities: [1.0, 0.8, 0.5],
            uncertainties: [0.02, 0.02, 0.02],
            filepath: '/tmp/test.toml',
          },
        ],
      },
      {
        residue: '16N',
        full_residue: 'VAL-16N',
        experiments: [
          {
            b1: '30',
            b1_actual: 30,
            b0: 600,
            carrier: 117.0,
            offsets: [0, 50, 100],
            intensities: [1.0, 0.9, 0.6],
            uncertainties: [0.02, 0.02, 0.02],
            filepath: '/tmp/test2.toml',
          },
        ],
      },
    ];

    mockExchangeConfig(api, {
      cest_profiles: mockProfiles,
      picks: {},
    });

    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );

    // Switch to Pick CEST tab
    const pickTabBtn = screen.getByRole('button', { name: /Pick CEST/i });
    fireEvent.click(pickTabBtn);

    // Verify initial pick mode pill displays CS_A
    await waitFor(() => {
      expect(screen.getByText(/Click to set: CS_A/i)).toBeDefined();
    });

    // Clicking the pill cycles to CS_B
    const pillBtn = screen.getByTitle(/Click to cycle pick mode/i);
    fireEvent.click(pillBtn);
    expect(screen.getByText(/Click to set: CS_B/i)).toBeDefined();

    // Clicking mock plot picks coordinate and auto-advances back to CS_A (for 2st model)
    const mockPlot = screen.getByTestId('mock-plot');
    fireEvent.click(mockPlot);
    expect(screen.getByText(/Click to set: CS_A/i)).toBeDefined();

    // Clicking Accept & Next advances to next profile
    const acceptBtn = screen.getByRole('button', { name: /Accept & Next/i });
    fireEvent.click(acceptBtn);

    // Selected residue dropdown should now be VAL-16N
    const select = screen.getByRole('combobox', { name: 'Residue' }) as HTMLSelectElement;
    expect(select.value).toBe('16N');
  });

  it('supports raw TOML editing and preview toggle in Parameters tab', async () => {
    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );
    await act(async () => {}); // the saved setup has answered

    const paramsBtn = screen.getByRole('button', { name: /^Parameters/i });
    fireEvent.click(paramsBtn);

    // Toggle Raw TOML
    const rawBtn = screen.getByRole('button', { name: /Edit Raw TOML/i });
    fireEvent.click(rawBtn);
    expect(screen.getByText(/Raw TOML Mode Active/i)).toBeDefined();

    // Toggle Preview
    const previewBtn = screen.getByRole('button', { name: /Generated parameters\.toml Preview/i });
    fireEvent.click(previewBtn);
    expect(screen.getByTitle(/Copy TOML to clipboard/i)).toBeDefined();
    expect(screen.getByTitle(/Download parameters\.toml/i)).toBeDefined();
  });

  it('supports Method Templates modal and raw edit mode in Methods tab', async () => {
    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );
    await act(async () => {}); // the saved setup has answered

    const methodsBtn = screen.getByRole('button', { name: /^Methods/i });
    fireEvent.click(methodsBtn);

    // Click Templates button
    const templatesBtn = screen.getByRole('button', { name: /Templates/i });
    fireEvent.click(templatesBtn);
    // Same Templates dialog as the CEST and CPMG pages
    expect(screen.getByText(/^Method Templates$/i)).toBeDefined();

    // Apply template
    const useTemplateBtns = screen.getAllByRole('button', { name: /Use Template/i });
    expect(useTemplateBtns.length).toBeGreaterThan(0);
    fireEvent.click(useTemplateBtns[0]);

    // The generated TOML lives in the side panel with copy / download.
    const panel = screen.getByRole('region', { name: /Generated method\.toml/i });
    expect(within(panel).getByRole('button', { name: /Copy method\.toml/i })).toBeDefined();
    expect(within(panel).getByRole('button', { name: /Download method\.toml/i })).toBeDefined();
  });

  it('renders Results tab with summary cards, separate CEST and CPMG plots, and forward CPMG axis', async () => {
    const api = (await import('../services/api')).default;
    const mockResults = {
      fit_mode: 'global',
      global: {
        kex_ab: 150.5,
        kex_ab_err: 5.2,
        pb: 0.045,
        pb_err: 0.003,
        kab: 6.77,
        kba: 143.73,
        tau_b: 0.00695,
        chi2: 124.5,
        chi2_red: 1.15,
        ndata: 120,
        nvarys: 12,
      },
      residues: {
        '15N': {
          cs_a: { value: 118.5, stderr: 0.02 },
          dw_ab: { value: 2.3, stderr: 0.05 },
          chi2_red: 1.12,
          experiments: [
            {
              experiment_type: 'cest',
              b1_label: 'B1=25Hz',
              exp_name: 'cest_exp1',
              exp_points: { x: [115, 116, 117, 118, 119], y: [0.95, 0.9, 0.5, 0.2, 0.8], y_err: [0.02, 0.02, 0.02, 0.02, 0.02] },
              calc_points: { x: [115, 116, 117, 118, 119], y: [0.94, 0.89, 0.51, 0.21, 0.79] },
            },
            {
              experiment_type: 'cpmg',
              b1_label: '600MHz CPMG',
              exp_name: 'cpmg_exp1',
              nu_cpmg: [50, 100, 200, 400, 800],
              r2eff: [18.5, 16.2, 14.1, 12.8, 12.1],
              r2eff_err: [0.4, 0.3, 0.3, 0.2, 0.2],
              fit_curve: {
                x: [50, 100, 200, 400, 800],
                y: [18.4, 16.1, 14.0, 12.7, 12.0],
              },
            },
          ],
        },
        '16N': {
          cs_a: { value: 122.1, stderr: 0.03 },
          dw_ab: { value: -1.8, stderr: 0.04 },
          chi2_red: 1.35,
          experiments: [
            {
              experiment_type: 'cest',
              b1_label: 'B1=25Hz',
              exp_name: 'cest_exp2',
              exp_points: { x: [120, 121, 122, 123], y: [0.9, 0.7, 0.3, 0.8], y_err: [0.02, 0.02, 0.02, 0.02] },
              calc_points: { x: [120, 121, 122, 123], y: [0.9, 0.7, 0.3, 0.8] },
            },
          ],
        },
      },
      residue_mapping: {
        '15N': 'ALA-15N',
        '16N': 'VAL-16N',
      },
    };

    (api.get as any).mockImplementation((url: string) => {
      if (url.includes('/results')) {
        return Promise.resolve({ data: { results: mockResults } });
      }
      return Promise.resolve({ data: {} });
    });

    const completedAnalysis = {
      ...baseAnalysis,
      status: 'COMPLETED',
    };

    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={completedAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );

    // Verify Results tab loads
    await waitFor(() => {
      expect(screen.getByText(/Global Analysis Summary/i)).toBeDefined();
    });

    // Verify summary card metric labels
    expect(screen.getByText('k_ex (ab)')).toBeDefined();
    expect(screen.getByText('p_b')).toBeDefined();
    expect(screen.getByText('k_ab (forward)')).toBeDefined();
    expect(screen.getByText('k_ba (backward)')).toBeDefined();
    expect(screen.getByText(whole('τ_B (Lifetime)'))).toBeDefined();
    expect(screen.getByText(whole('Reduced χ²'))).toBeDefined();
    expect(screen.getByText(whole('Overall χ²'))).toBeDefined();

    // Verify PDF report and ZIP export buttons
    expect(screen.getByRole('button', { name: /Report \(PDF\)/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Download Output \(ZIP\)/i })).toBeDefined();

    // Verify both CEST and CPMG sections appear for residue 15N
    const cest = screen.getByRole('region', { name: 'CEST profile' });
    const cpmg = screen.getByRole('region', { name: 'CPMG dispersion' });

    // The offset axis runs from high to low, the ν_CPMG axis from zero up; residuals share the axis of their profile
    const ranges = (panel: HTMLElement) => within(panel).getAllByTestId('mock-plot').map(p => JSON.parse(p.getAttribute('data-xaxis-range')!));
    expect(ranges(cest)).toHaveLength(2);
    for (const [left, right] of ranges(cest)) expect(left).toBeGreaterThan(right);
    expect(ranges(cpmg)).toHaveLength(2);
    for (const [left, right] of ranges(cpmg)) {
      expect(left).toBe(0);
      expect(right).toBeGreaterThan(800);
    }

    // Test thumbnail grid toggle
    const thumbnailsBtn = screen.getByRole('button', { name: /Thumbnails/i });
    fireEvent.click(thumbnailsBtn);
    expect(screen.getByText(/All Residues Thumbnail Grid/i)).toBeDefined();

    // Switch back to single view
    const singleBtn = screen.getByRole('button', { name: /Single/i });
    fireEvent.click(singleBtn);
    expect(screen.getByRole('region', { name: 'CEST profile' })).toBeDefined();

    // Test filtering residues
    const searchInput = screen.getByPlaceholderText(/Filter residues/i);
    fireEvent.change(searchInput, { target: { value: 'VAL-16N' } });
    expect(screen.getByText(/1 \/ 2/i)).toBeDefined();
  });

  it('renders Methods tab with valid initial step, templates, and no false validation warnings', async () => {
    render(
      <ExchangeAnalysisManager
        projectUuid="proj-123"
        analysis={baseAnalysis}
        availableSpectra={[]}
        onUpdate={vi.fn()}
      />
    );
    await act(async () => {}); // the saved setup has answered

    // Switch to Methods tab
    const methodsTabBtn = screen.getByRole('button', { name: /Methods/i });
    fireEvent.click(methodsTabBtn);

    expect(screen.getByText(/ChemEx Method Configuration/i)).toBeDefined();

    // Verify there are no validation warnings for unknown parameters R1_B or R2_B
    expect(screen.queryByText(/Unknown parameter "R2_B"/i)).toBeNull();
    expect(screen.queryByText(/Unknown parameter "R1_B"/i)).toBeNull();
    expect(screen.queryByText(/has no parameters in FIT and no GRID search defined/i)).toBeNull();

    // Verify Templates modal can be opened and contains Exchange template
    const templatesBtn = screen.getByRole('button', { name: /Templates/i });
    fireEvent.click(templatesBtn);

    expect(screen.getByText(/^Method Templates$/i)).toBeDefined();
    expect(screen.getByText(/^2-state CEST \+ CPMG$/i)).toBeDefined();
    expect(screen.getByText(/GRID → TRF refine \(CEST \+ CPMG\)/i)).toBeDefined();
  });


  it('loads what a link opens', async () => {
    const api = (await import('../services/api')).default;
    const asked = () => vi.mocked(api.get).mock.calls.map(([url]) => String(url).split('/').at(-1));
    const show = () => render(<ExchangeAnalysisManager projectUuid="p" analysis={{ ...baseAnalysis, status: 'FAILED' }} availableSpectra={[]} onUpdate={vi.fn()} />);
    window.history.replaceState(null, '', '/?tab=logs');
    show();
    await waitFor(() => expect(asked()).toContain('logs'));
    expect(asked()).not.toContain('results');
    cleanup();
    window.history.replaceState(null, '', '/?tab=results');
    show();
    await waitFor(() => expect(asked()).toContain('results'));
  });
});
