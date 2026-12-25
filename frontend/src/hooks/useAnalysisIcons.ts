import atomSpinDark from '../assets/atom_spin_dark.jpg';
import atomSpinLight from '../assets/atom_spin_light.jpg';
import fitParametersDark from '../assets/fit_parameters_dark.jpg';
import fitParametersLight from '../assets/fit_parameters_light.jpg';
import nmrSpectraDark from '../assets/nmr_spectra_dark.jpg';
import nmrSpectraLight from '../assets/nmr_spectra_light.jpg';
import peakFittingDark from '../assets/peak_fitting_dark.jpg';
import peakFittingLight from '../assets/peak_fitting_light.jpg';
import terminalLogsDark from '../assets/terminal_logs_dark.jpg';
import terminalLogsLight from '../assets/terminal_logs_light.jpg';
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
