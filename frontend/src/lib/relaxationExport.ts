import { jsPDF } from 'jspdf';
import Plotly from 'plotly.js';
import type { RelaxationAnalysis, RelaxationResults } from '../components/relaxation/types';
import { isResidueExcluded } from './residueExclusion';

/** Download the rates of the residues that are not excluded as CSV. */
export function exportRatesCsv(
  analysis: RelaxationAnalysis,
  results: RelaxationResults,
  excludedResidues: string[],
) {
  const uncMethod = results.uncertainty_statistics?.methods?.mcmc
    ? 'mcmc'
    : results.uncertainty_statistics?.methods?.monte_carlo
    ? 'monte_carlo'
    : results.uncertainty_statistics?.methods?.bootstrap
    ? 'bootstrap'
    : 'covariance';

  const errLabel = uncMethod === 'mcmc'
    ? 'Rate Error (Posterior Median ± HPD)'
    : uncMethod === 'monte_carlo'
    ? 'Rate Error (Resampled SD - MC)'
    : uncMethod === 'bootstrap'
    ? 'Rate Error (Resampled SD - BS)'
    : 'Rate Error (LSQ ± Covariance)';

  const ampErrLabel = uncMethod === 'covariance'
    ? 'Amp Err (LSQ ± Covariance)'
    : 'Amp Err (Resampled SD)';

  const headers = [
    'Res #',
    'Res Name',
    'Assignment',
    analysis.analysis_type === 'hetNOE' ? 'Ratio' : 'Rate (s-1)',
    errLabel,
    'Amplitude',
    ampErrLabel,
    'ChiSqr',
    'Red ChiSqr',
    'Interval 68 Lower',
    'Interval 68 Upper',
    'Interval 95 Lower',
    'Interval 95 Upper',
    'Noise Model',
    'Uncertainty Method'
  ];

  const rows = results.peak_results
    .filter((p: any) => !isResidueExcluded(p.assignment, excludedResidues) && (p.res_num == null || !isResidueExcluded(p.res_num, excludedResidues)))
    .map((p: any) => [
    p.res_num || '',
    p.res_name || '',
    p.assignment,
    p.rate.toFixed(4),
    p.rate_err.toFixed(4),
    p.amplitude.toFixed(2),
    p.amplitude_err.toFixed(2),
    p.chisqr.toFixed(4),
    p.redchi.toFixed(4),
    p.interval_68 ? p.interval_68[0].toFixed(4) : (p.rate - p.rate_err).toFixed(4),
    p.interval_68 ? p.interval_68[1].toFixed(4) : (p.rate + p.rate_err).toFixed(4),
    p.interval_95 ? p.interval_95[0].toFixed(4) : (p.rate - 1.95996 * p.rate_err).toFixed(4),
    p.interval_95 ? p.interval_95[1].toFixed(4) : (p.rate + 1.95996 * p.rate_err).toFixed(4),
    results.noise_model || (p.noise_metadata?.source ?? 'lineshape'),
    uncMethod
  ]);

  const csvContent = [headers, ...rows].map(e => e.join(",")).join("\n");
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", `${analysis.name}_results.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/** Download the decay curves of the residues that are not excluded as PDF. */
export async function exportProfilesPdf(
  analysis: RelaxationAnalysis,
  results: RelaxationResults,
  excludedResidues: string[],
  projectUuid: string,
) {
  const doc = new jsPDF();
  const title = `${analysis.name} - Relaxation Profiles`;
  
  // Header
  doc.setFontSize(22);
  doc.setTextColor(30, 41, 59); // slate-800
  doc.text(title, 20, 25);
  
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139); // slate-500
  doc.text(`Generated on: ${new Date().toLocaleString()}`, 20, 32);
  doc.text(`Project UUID: ${projectUuid}`, 20, 37);
  doc.text(`Analysis Type: ${analysis.analysis_type}`, 20, 42);
  
  let yPos = 55;
  const plotsPerPage = 2;
  let plotCount = 0;

  // Sort by residue number (excluding hidden residues)
  const sortedPeaks = [...results.peak_results]
    .filter((p: any) => !isResidueExcluded(p.assignment, excludedResidues) && (p.res_num == null || !isResidueExcluded(p.res_num, excludedResidues)))
    .sort((a, b) => (a.res_num || 0) - (b.res_num || 0));

  for (const peak of sortedPeaks) {
      if (plotCount > 0 && plotCount % plotsPerPage === 0) {
          doc.addPage();
          yPos = 20;
      }

      // Add peak info
      doc.setFontSize(12);
      doc.setTextColor(30, 41, 59);
      doc.text(`${peak.assignment} (${analysis.analysis_type})`, 20, yPos);
      
      doc.setFontSize(9);
      doc.setTextColor(100, 116, 139);
      doc.text(`Rate: ${peak.rate.toFixed(4)} ± ${peak.rate_err.toFixed(4)} s⁻¹ | Red χ²: ${peak.redchi.toFixed(3)}`, 20, yPos + 5);

      // Figure configuration for static image export
      const figure = {
          data: [
              {
                  x: peak.times,
                  y: peak.intensities,
                  type: 'scatter',
                  mode: 'markers',
                  name: 'Observed',
                  marker: { color: '#6366f1', size: 10, line: { color: 'white', width: 1 } },
              },
              {
                  x: Array.from({length: 100}, (_, i) => Math.min(...peak.times) + i * (Math.max(...peak.times) - Math.min(...peak.times)) / 99),
                  y: Array.from({length: 100}, (_, i) => {
                      const t = Math.min(...peak.times) + i * (Math.max(...peak.times) - Math.min(...peak.times)) / 99;
                      return peak.amplitude * Math.exp(-peak.rate * t);
                  }),
                  type: 'scatter',
                  mode: 'lines',
                  name: 'Model Fit',
                  line: { color: '#f43f5e', width: 3, shape: 'spline' },
              }
          ],
          layout: {
              width: 700,
              height: 350,
              margin: { l: 60, r: 20, b: 60, t: 20 },
              xaxis: { title: { text: 'Delay (ms)' }, gridcolor: '#f1f5f9' },
              yaxis: { title: { text: 'Intensity' }, gridcolor: '#f1f5f9' },
              paper_bgcolor: 'white',
              plot_bgcolor: 'white',
          }
      };

      try {
          // @ts-ignore
          const imgData = await Plotly.toImage(figure, { format: 'png', width: 700, height: 350 });
          doc.addImage(imgData, 'PNG', 20, yPos + 8, 170, 65);
      } catch (err) {
          console.error("PDF Image generation failed", err);
      }
      yPos += 100;
      plotCount++;
  }

  // Add page numbers
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(`Page ${i} of ${totalPages}`, 105, 285, { align: 'center' });
  }
  
  doc.save(`${analysis.name}_profiles.pdf`);
}
