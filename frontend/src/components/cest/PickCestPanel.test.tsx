/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';

const plots: any[] = [];
vi.mock('../Plot', () => ({
  default: (props: any) => {
    plots.push(props);
    return <div data-testid="plot" />;
  },
  PLOT_COLORS: { primary: '#2563eb' },
}));

const post = vi.fn();
vi.mock('../../services/api', () => ({ default: { post: (...a: any[]) => post(...a) } }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

import { PickCestPanel, type CestMasks, type CestPickSet, type PickKey } from './PickCestPanel';
import { EMPTY_REVIEW, type ReviewState } from '../../lib/residueReview';

const XI = 0.101329118;
const HZ = 600 * XI;
function profile(residue: string, cs: number, hsqc?: number) {
  const offsets = [-100000];
  const intensities = [1];
  for (let i = 0; i < 41; i++) {
    const ppm = 116 + i * 0.1;
    offsets.push((ppm - 118) * HZ);
    intensities.push(1 - 0.6 / (1 + ((ppm - cs) / 0.2) ** 2));
  }
  return {
    residue,
    cs_hsqc: hsqc,
    experiments: [
      { b1: '600MHz_67hz', b0: 600, carrier: 118, offsets, intensities, uncertainties: intensities.map(() => 0.01) },
      { b1: '600MHz_25hz', b1_actual: 25, b0: 600, carrier: 118, offsets, intensities: intensities.map(v => v * 0.98), uncertainties: [] },
    ],
  };
}

function Harness(props: { fittedShifts?: any; initialPicks?: Record<string, CestPickSet>; model?: string; onChangeModel?: (m: string) => void; onInitFromPeaks?: () => number }) {
  const [picks, setPicks] = useState<Record<string, CestPickSet>>(props.initialPicks ?? {});
  const [mode, setMode] = useState<PickKey>('cs_a');
  const [masks, setMasks] = useState<CestMasks>({});
  const [review, setReview] = useState<ReviewState>(EMPTY_REVIEW);
  return (
    <>
      <PickCestPanel
        profiles={[profile('10N', 117.73, 117.9), profile('11N', 118.5)]}
        picks={picks}
        onPick={(res, key, v) => {
          const before = picks[res];
          // Like the managers: a user CS_A pick clears the auto (peak position) marker.
          setPicks(p => ({ ...p, [res]: { ...p[res], [key]: v, ...(key === 'cs_a' ? { cs_a_auto: undefined } : {}) } }));
          return () => setPicks(p => ({ ...p, [res]: before ?? {} }));
        }}
        pickMode={mode}
        setPickMode={setMode}
        model={props.model ?? '2st'}
        onChangeModel={props.onChangeModel}
        xiRatio={XI}
        unitLabel="ppm"
        masks={masks}
        setMasks={u => setMasks(u)}
        isExcluded={() => false}
        toggleExclude={() => {}}
        review={review}
        setReview={u => setReview(u)}
        fittedShifts={props.fittedShifts}
        projectUuid="p"
        analysisUuid="a"
        onInitFromPeaks={props.onInitFromPeaks}
      />
      <pre data-testid="state">{JSON.stringify({ picks, masks, mode })}</pre>
    </>
  );
}

const state = () => JSON.parse(screen.getByTestId('state').textContent || '{}');
const mainPlot = () => plots.filter(p => p.layout?.yaxis?.title === 'I/I0').at(-1);
const dataTraces = () => mainPlot().data.filter((t: any) => t.meta?.kind === 'data');
const click = (ev: any) => act(() => mainPlot().onClick(ev));

describe('PickCestPanel', () => {
  beforeEach(() => {
    plots.length = 0;
    post.mockReset();
    post.mockResolvedValue({ data: { fits: {}, r2_stats: { flagged: [], median: null, threshold: null } } });
    window.history.replaceState(null, '', '/');
  });
  afterEach(cleanup);

  it('labels axes and fields correctly and draws raw data as markers only', () => {
    render(<Harness />);
    const p = mainPlot();
    expect(p.layout.xaxis.title).toBe('¹⁵N offset (ppm)');
    expect(p.layout.yaxis.title).toBe('I/I0');
    expect(dataTraces().map((t: any) => t.name)).toEqual(['600 MHz, B1 = 67 Hz', '600 MHz, B1 = 25 Hz']);
    for (const t of dataTraces()) expect(t.mode).toBe('markers');
    // Error bars only where uncertainties exist.
    expect(dataTraces()[0].error_y?.visible).toBe(true);
    expect(dataTraces()[1].error_y).toBeUndefined();
  });

  it('click places the pick in place; Alt-click snaps to the dip minimum', () => {
    render(<Harness />);
    click({ points: [{ x: 117.5 }] });
    expect(state().picks['10N'].cs_a).toBe(117.5);
    expect(state().mode).toBe('cs_b');
    click({ points: [{ x: 117.5 }], event: { altKey: true } });
    expect(state().picks['10N'].cs_b).toBeCloseTo(117.73, 1);
  });

  it('picks between the data points', () => {
    render(<Harness />);
    expect(mainPlot().layout.clickanywhere).toBe(true);
    click({ points: [], xaxes: [{ p2c: () => 118.234, _offset: 0 }], event: { pointerX: 10 } });
    expect(state().picks['10N'].cs_a).toBe(118.234);
  });

  /** The click event Plotly sends from the element that was pressed: the plot area or a pick line. */
  const pressed = (layer: 'nsewdrag' | 'shapelayer', init: MouseEventInit) => {
    const graph = document.createElement('div');
    graph.className = 'js-plotly-plot';
    Object.assign(graph, { _fullLayout: { xaxis: { p2c: () => 117.5, _offset: 0 } } });
    const el = document.createElement('div');
    el.className = layer;
    graph.appendChild(el);
    screen.getByTestId('pick-plot').appendChild(graph);
    fireEvent.click(el, init);
    graph.remove();
  };

  it('a double click only resets the zoom, and leaves no pick behind', () => {
    render(<Harness initialPicks={{ '10N': { cs_a: 118 } }} />);
    const zoom = () => mainPlot().layout.xaxis.uirevision;
    const before = zoom();
    click({ points: [{ x: 117.5 }], event: { altKey: false, detail: 1 } });
    pressed('nsewdrag', { detail: 1 });
    expect(state().picks['10N'].cs_a).toBe(117.5);
    expect(zoom()).toBe(before); // a pick keeps the zoom
    click({ points: [{ x: 117.5 }], event: { altKey: false, detail: 2 } });
    pressed('nsewdrag', { detail: 2 });
    expect(state().picks['10N']).toEqual({ cs_a: 118 });
    expect(state().mode).toBe('cs_a');
    expect(zoom()).not.toBe(before);
  });

  it('Alt-click on a pick line snaps too; a plain click there does nothing', () => {
    render(<Harness />);
    pressed('shapelayer', { detail: 1 });
    expect(state().picks).toEqual({});
    pressed('shapelayer', { detail: 1, altKey: true });
    expect(state().picks['10N'].cs_a).toBeCloseTo(117.73, 1);
  });

  it('uses the click clientX and graph scale instead of a stale Plotly pointerX', () => {
    render(<Harness />);
    const p2c = vi.fn(() => 117.31);
    const graph = {
      _fullLayout: { width: 400 },
      getBoundingClientRect: () => ({ left: 100, width: 200 }),
    };
    const target = { closest: vi.fn(() => graph) };
    click({
      points: [{ x: 124, xaxis: { p2c, _offset: 50 } }],
      event: { clientX: 225, pointerX: 150, target, altKey: false },
    });
    expect(p2c).toHaveBeenCalledWith(200);
    expect(state().picks['10N'].cs_a).toBe(117.31);
  });

  it('shows signed Δϖ in ppm and Hz', () => {
    render(<Harness initialPicks={{ '10N': { cs_a: 118, cs_b: 117 } }} />);
    expect(screen.getByTestId('delta-varpi').textContent).toBe(`· Δϖ −1.000 ppm (−${(HZ).toFixed(1)} Hz)`);
  });

  it('shift-click masks an offset (hollow marker), shift-click again unmasks', () => {
    render(<Harness />);
    const t = dataTraces()[0];
    const pt = { x: t.x[5], customdata: t.customdata[5], data: t };
    click({ points: [pt], event: { shiftKey: true } });
    expect(state().masks).toEqual({ '600MHz_67hz': [6] });
    expect(dataTraces()[0].marker.symbol[5]).toBe('circle-open');
    expect(state().picks).toEqual({}); // masking does not pick
    click({ points: [{ ...pt, data: dataTraces()[0] }], event: { shiftKey: true } });
    expect(state().masks).toEqual({});
  });

  it('dragging a pick line moves the pick', () => {
    render(<Harness initialPicks={{ '10N': { cs_a: 118, cs_b: 119 } }} />);
    act(() => mainPlot().onRelayout({ 'shapes[1].x0': 119.4, 'shapes[1].x1': 119.4 }));
    expect(state().picks['10N'].cs_b).toBe(119.4);
  });

  it('suggests CS_A from the previous run, else HSQC; Accept commits it', () => {
    render(<Harness fittedShifts={{ '11N': { cs_a: 118.45 } }} />);
    expect(screen.getByText(/suggested CS_A 117.900 \(HSQC peak\)/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Accept & Next/ }));
    expect(state().picks['10N'].cs_a).toBe(117.9);
    expect(screen.getByText(/suggested CS_A 118.450 \(previous run\)/)).toBeDefined();
  });

  it('an auto-filled CS_A pick (peak fit) is marked, not counted as reviewed, and Accept confirms it', () => {
    render(<Harness initialPicks={{ '10N': { cs_a: 117.9, cs_a_auto: true } }} />);
    expect(screen.getByTestId('cs-a-auto').textContent).toContain('peak fit');
    expect(document.querySelector('[data-auto="true"]')?.textContent).toContain('117.900');
    expect(screen.getByTestId('review-progress').textContent).toBe('0 / 2 reviewed');
    fireEvent.click(screen.getByRole('button', { name: /Accept & Next/ }));
    expect(state().picks['10N']).toEqual({ cs_a: 117.9 });
    expect(screen.getByTestId('review-progress').textContent).toBe('1 / 2 reviewed');
  });

  it('offers "CS_A from peak fit" while residues with a peak position lack a CS_A pick', () => {
    const init = vi.fn(() => 1);
    render(<Harness onInitFromPeaks={init} />);
    fireEvent.click(screen.getByRole('button', { name: /CS_A from peak fit \(1\)/ }));
    expect(init).toHaveBeenCalledTimes(1);
    cleanup();
    render(<Harness onInitFromPeaks={init} initialPicks={{ '10N': { cs_a: 117.9, cs_a_auto: true } }} />);
    expect(screen.queryByRole('button', { name: /CS_A from peak fit/ })).toBeNull();
  });

  it('No excited state is distinct from unreviewed in the table', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'No excited state' }));
    expect(document.querySelector('[data-status="no_excited_state"]')).not.toBeNull();
    expect(document.querySelector('[data-status="unreviewed"]')).not.toBeNull();
  });

  it('overlays the one-state fit and residual subplot, and marks high R2', async () => {
    const fitExp = (label: string) => ({ label, x_ppm: [117, 118], planes: [1, 2], residuals: [0.01, -0.02], used: [true, false], curve: { x_ppm: [117, 118], y: [0.9, 0.5] } });
    post.mockResolvedValue({
      data: {
        fits: { '10N': { cs_a: 117.7, r2: 31.2, r2_err: 0.4, r1: 1.5, redchi: 1.1, experiments: [fitExp('600MHz_67hz')] } },
        r2_stats: { flagged: ['10N'], median: 10.1, threshold: 14 },
      },
    });
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('one-state-r2').textContent).toContain('31.2'));
    expect(post).toHaveBeenCalledWith('/api/projects/p/analysis/a/inspection/cest/one-state', { masks: {}, xi: XI });
    expect(screen.getByTestId('one-state-r2').className).toContain('amber');
    const p = mainPlot();
    const fitLine = p.data.find((t: any) => t.mode === 'lines');
    expect(fitLine.name).toContain('one-state fit');
    expect(p.data.find((t: any) => t.yaxis === 'y2').mode).toBe('markers');
    expect(p.layout.yaxis2).toBeDefined();
    expect(p.layout.xaxis.anchor).toBe('y2');
  });

  it('difference trace toggle adds low − high B1 markers on a secondary axis', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Difference trace' }));
    const d = mainPlot().data.find((t: any) => t.yaxis === 'y3');
    expect(d.mode).toBe('markers');
    expect(d.name).toBe('Difference: 600 MHz, B1 = 25 Hz − 600 MHz, B1 = 67 Hz');
  });

  it('heatmap row click selects that residue', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /Overview heatmap/ }));
    const heat = plots.filter(p => p.data?.[0]?.type === 'heatmap');
    expect(heat).toHaveLength(2);
    const h = heat.at(-1);
    // Lowest residue number on top; rows normalised to their own baseline by default.
    expect(h.layout.yaxis.autorange).toBe('reversed');
    expect(h.data[0].zmax).toBe(1);
    expect(Math.max(...h.data[0].z[0].filter((v: number | null) => v !== null))).toBeCloseTo(1, 1);
    act(() => h.onClick({ points: [{ customdata: ['11N', 0.5] }] }));
    expect(new URLSearchParams(window.location.search).get('res')).toBe('11N');
    // Raw mode: colour range fitted to the panel's data, not 0–1.05.
    fireEvent.click(screen.getByRole('button', { name: 'Raw I/I0' }));
    const raw = plots.filter(p => p.data?.[0]?.type === 'heatmap').at(-1);
    expect(raw.data[0].zmax).toBeLessThan(1.05);
    expect(raw.data[0].zmin).toBeGreaterThan(0);
  });

  it('adds extra excited states (C) beyond the model, with Δϖ_AC and a model warning', () => {
    const onChangeModel = vi.fn();
    render(<Harness initialPicks={{ '10N': { cs_a: 118, cs_b: 117 } }} onChangeModel={onChangeModel} />);
    fireEvent.click(screen.getByRole('button', { name: /\+ Add state C/ }));
    expect(state().mode).toBe('cs_c');
    click({ points: [{ x: 120.5 }] });
    expect(state().picks['10N'].cs_c).toBe(120.5);
    expect(screen.getByTestId('delta-varpi-cs_c').textContent).toContain('Δϖ_AC +2.500 ppm');
    // Cycling now covers A → B → C.
    expect(state().mode).toBe('cs_a');
    expect(screen.getByTestId('model-states-warning').textContent).toContain('Picks define 3 states; model 2st fits 2');
    fireEvent.click(screen.getByRole('button', { name: 'use 3st' }));
    expect(onChangeModel).toHaveBeenCalledWith('3st');
    // The table gets a CS_C column.
    expect(screen.getByText('CS_C pick')).toBeDefined();
  });

  it('keyboard C arms CS_C; × removes a pick', () => {
    render(<Harness initialPicks={{ '10N': { cs_a: 118, cs_b: 117 } }} model="3st" />);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    });
    expect(state().mode).toBe('cs_c');
    fireEvent.click(screen.getByRole('button', { name: 'Remove CS_B' }));
    expect(state().picks['10N'].cs_b).toBeNull();
    expect(screen.queryByTestId('model-states-warning')).toBeNull();
  });

  it('a picked residue can be reset to unreviewed and stays unreviewed', () => {
    render(<Harness initialPicks={{ '10N': { cs_a: 118 } }} />);
    const statusBtn = () => screen.getAllByRole('button', { name: 'Status of 10N' })[0];
    expect(statusBtn().textContent).toContain('Picked');
    fireEvent.click(statusBtn());
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reset to unreviewed' }));
    expect(statusBtn().textContent).toContain('Unreviewed');
  });

  it('warns when "no excited state" conflicts with a minor-state pick', () => {
    render(<Harness initialPicks={{ '10N': { cs_a: 118, cs_b: 119.9 } }} />);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    });
    expect(screen.getAllByTestId('status-warning')[0].getAttribute('title')).toContain('has CS_B pick');
    fireEvent.click(screen.getByRole('button', { name: 'Remove CS_B' }));
    expect(screen.queryAllByTestId('status-warning')).toHaveLength(0);
  });
});
