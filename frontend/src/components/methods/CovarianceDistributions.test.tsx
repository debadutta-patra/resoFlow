/**
 * @vitest-environment jsdom
 *
 * The covariance method of R1, R2 and hetNOE analyses has no samples: its pop-ups draw the
 * normal distribution of the value and its error, and ask the server for nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import api from '../../services/api';
import StatisticsResultsSection from './StatisticsResultsSection';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('../Plot', () => ({ default: ({ data }: { data: { type: string }[] }) => <div data-testid="plot">{data[0].type}</div> }));
vi.mock('../../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));

const get = vi.mocked(api.get);
afterEach(() => {
  cleanup();
  get.mockReset();
});

const R2 = 'R2, NUC->3LYS';
const I0 = 'I0, NUC->3LYS';
const summary = (r2Error: number, i0Error: number) => ({
  [R2]: { median: 8.4, standard_deviation: r2Error, percentile_95_lower: 8, percentile_95_upper: 8.8 },
  [I0]: { median: 3.9e8, standard_deviation: i0Error, percentile_95_lower: 3.8e8, percentile_95_upper: 4e8 },
});
const correlations = { parameters: [R2, I0], matrix: [[1, 0.6], [0.6, 1]] };

function show(i0Error = 5e6, matrix = correlations.matrix) {
  const methods = {
    covariance: { method_name: 'Covariance', status: 'completed', summary: summary(0.2, i0Error), correlations: { ...correlations, matrix } },
    mcmc: { method_name: 'MCMC', status: 'completed', summary: summary(0.21, 5e6), correlations },
  };
  render(<StatisticsResultsSection projectUuid="p" analysisUuid="a" uncertaintyStatistics={{ methods }} />);
}

const row = (name: string) => screen.getByTitle(`Raw TOML key: ${name}`);

describe('distributions of the covariance method', () => {
  it('draws a curve for a parameter without a request', () => {
    show();
    fireEvent.click(row(R2));
    expect(screen.getByTestId('plot').textContent).toBe('scatter');
    expect(screen.getByText(/draws no samples. This is the normal distribution/)).toBeDefined();
    expect(screen.getByText('Standard error')).toBeDefined();
    expect(get).not.toHaveBeenCalled();
  });

  it('draws the joint distribution of a pair without a request', () => {
    show();
    fireEvent.click(screen.getByTitle(/Click to view 2D joint/));
    expect(screen.getByTestId('plot').textContent).toBe('heatmap');
    expect(screen.getByText(/r = \+0\.600/)).toBeDefined();
    expect(get).not.toHaveBeenCalled();
  });

  it('shows no correlations for older runs, which did not save them', () => {
    show(5e6, []);
    expect(screen.queryByText(/Pairwise Correlation Matrix/)).toBeNull();
  });

  it('says so when the saved error is too small to draw', () => {
    show(3e-9);
    fireEvent.click(row(I0));
    expect(screen.getByText(/Run the analysis again/)).toBeDefined();
    expect(screen.queryByTestId('plot')).toBeNull();
  });

  it('offers no samples to download', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    expect(screen.queryByText(/Download Replicates/)).toBeNull();
    expect(screen.getByText(/no samples to download/)).toBeDefined();
  });

  it('still asks for the samples of MCMC, and shows their standard deviation', async () => {
    get.mockResolvedValue({
      data: { sample_count: 5000, bin_centers: [8, 8.4], counts: [3, 9], median: 8.4, std_dev: 0.21, percentile_95_lower: 8, percentile_95_upper: 8.8 },
    });
    show();
    fireEvent.click(screen.getByRole('button', { name: /^MCMC/ }));
    fireEvent.click(row(R2));
    await waitFor(() => expect(screen.getByTestId('plot').textContent).toBe('bar'));
    expect(get.mock.calls[0][0]).toContain('method_name=mcmc');
    expect(screen.getByText('SD (mcmc)').nextElementSibling?.textContent).toMatch(/^0\.21/);
  });
});
