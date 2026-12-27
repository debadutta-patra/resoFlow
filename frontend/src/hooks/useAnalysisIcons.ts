import atomSpinDark from '../assets/atom_spin_dark.webp';
import atomSpinLight from '../assets/atom_spin_light.webp';
import fitParametersDark from '../assets/fit_parameters_dark.webp';
import fitParametersLight from '../assets/fit_parameters_light.webp';
import nmrSpectraDark from '../assets/nmr_spectra_dark.webp';
import nmrSpectraLight from '../assets/nmr_spectra_light.webp';
import peakFittingDark from '../assets/peak_fitting_dark.webp';
import peakFittingLight from '../assets/peak_fitting_light.webp';
import terminalLogsDark from '../assets/terminal_logs_dark.webp';
import terminalLogsLight from '../assets/terminal_logs_light.webp';
import { useTheme } from '../context/ThemeContext';

/** The pictures on the tabs and section headings of the analysis pages, for the current theme. */
export function useAnalysisIcons() {
  const { theme } = useTheme();
  const isDarkTheme = theme === 'dark';
  return {
    isDarkTheme,
    atomSpinIcon: isDarkTheme ? atomSpinDark : atomSpinLight,
    fitParametersIcon: isDarkTheme ? fitParametersDark : fitParametersLight,
    nmrSpectraIcon: isDarkTheme ? nmrSpectraDark : nmrSpectraLight,
    peakFittingIcon: isDarkTheme ? peakFittingDark : peakFittingLight,
    terminalLogsIcon: isDarkTheme ? terminalLogsDark : terminalLogsLight,
  };
}
