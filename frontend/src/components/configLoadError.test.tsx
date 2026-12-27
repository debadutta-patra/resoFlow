/**
 * @vitest-environment jsdom
 */
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import CestAnalysisManager from './CestAnalysisManager';
import { CpmgAnalysisManager } from './CpmgAnalysisManager';
import { ExchangeAnalysisManager } from './ExchangeAnalysisManager';

const DETAIL = 'The saved configuration of this analysis is damaged and cannot be read.';

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn((url: string) =>
      /\/(cest|cpmg|exchange)\/config$/.test(url)
        ? Promise.reject({ response: { status: 409, data: { detail: DETAIL } } })
        : Promise.resolve({ data: {} })
    ),
    post: vi.fn().mockResolvedValue({ data: {} }),
    put: vi.fn().mockResolvedValue({ data: {} }),
  },
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ key: 'default', pathname: '/' }) }));
vi.mock('../context/RunsContext', () => ({ useOptionalUserRuns: () => ({ refreshRuns: vi.fn() }) }));
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }));
vi.mock('./Plot', () => ({ default: () => null, PLOT_COLORS: { primary: '#2563eb', secondary: '#9333ea' } }));

describe('a saved configuration that cannot be read', () => {
  afterEach(cleanup);

  it.each([
    ['15N-CEST', CestAnalysisManager],
    ['CPMG', CpmgAnalysisManager],
    ['EXCHANGE', ExchangeAnalysisManager],
  ])('is reported on the %s page instead of showing empty settings', async (type, Manager) => {
    const Page = Manager as unknown as ComponentType<Record<string, unknown>>;
    render(
      <Page
        projectUuid="p"
        analysis={{ id: 1, analysis_uuid: 'a', name: 'n', analysis_type: type, status: 'SETUP', parameters: null }}
        availableSpectra={[]}
        spectra={[]}
        allAnalyses={[]}
      />
    );
    expect(await screen.findByText(DETAIL)).toBeTruthy();
  });
});
