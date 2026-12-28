// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AnalysisTypeIcon,
  analysisIconFor,
  CestProfileIcon,
  CombinedExchangeIcon,
  CpmgDispersionIcon,
  FidProcessingIcon,
  FitResultsIcon,
  HetNoeIcon,
  IconTile,
  MethodsPipelineIcon,
  NmrSpectraIcon,
  ParametersIcon,
  PeakFittingIcon,
  ProteinStructureIcon,
  R1RelaxationIcon,
  R2RelaxationIcon,
  ResoFlowLogo,
  SpectralDensityIcon,
  SpinInfoIcon,
  TerminalLogsIcon,
} from './index';

afterEach(cleanup);

const ALL_ICONS = [
  ResoFlowLogo,
  NmrSpectraIcon,
  ProteinStructureIcon,
  FidProcessingIcon,
  SpinInfoIcon,
  CestProfileIcon,
  CpmgDispersionIcon,
  ParametersIcon,
  MethodsPipelineIcon,
  TerminalLogsIcon,
  PeakFittingIcon,
  FitResultsIcon,
  SpectralDensityIcon,
  R1RelaxationIcon,
  R2RelaxationIcon,
  HetNoeIcon,
  CombinedExchangeIcon,
];

describe('NmrIcons', () => {
  it('renders every icon as a decorative svg hidden from screen readers', () => {
    for (const Icon of ALL_ICONS) {
      const { container } = render(<Icon className="w-6 h-6" />);
      const svg = container.querySelector('svg');
      expect(svg).toBeTruthy();
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      cleanup();
    }
  });

  it('gives each ResoFlowLogo instance unique gradient ids', () => {
    const { container } = render(
      <div>
        <ResoFlowLogo />
        <ResoFlowLogo />
      </div>,
    );
    const ids = [...container.querySelectorAll('linearGradient')].map((g) => g.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    ['R1', R1RelaxationIcon],
    ['T1', R1RelaxationIcon],
    ['R2', R2RelaxationIcon],
    ['T2', R2RelaxationIcon],
    ['hetNOE', HetNoeIcon],
    ['SDM', SpectralDensityIcon],
    ['15N-CEST', CestProfileIcon],
    ['CEST', CestProfileIcon],
    ['CPMG', CpmgDispersionIcon],
    ['EXCHANGE', CombinedExchangeIcon],
    ['unknown', FitResultsIcon],
  ])('maps analysis type %s to the expected icon', (type, expected) => {
    expect(analysisIconFor(type)).toBe(expected);
  });

  it('renders AnalysisTypeIcon and IconTile cleanly', () => {
    const { container } = render(
      <div>
        <AnalysisTypeIcon analysisType="15N-CEST" className="w-4 h-4" />
        <IconTile icon={MethodsPipelineIcon} size="md" />
      </div>,
    );
    expect(container.querySelectorAll('svg')).toHaveLength(2);
  });
});
