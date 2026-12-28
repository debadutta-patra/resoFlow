# Reports and export

resoFlow produces four kinds of output from a completed analysis: an interactive report in the browser, a PDF report, a ZIP of publication plots, and a reproducible archive of the whole run.

## The interactive report

The report page shows the same content as the PDF in the browser, and is available for CPMG, CEST, combined exchange, R1, R2, hetNOE and SDM analyses. Choose a colour palette before you download; the default is the colour-blind-safe Okabe–Ito palette.

!!! example "Screenshot placeholder · `report-html`"
    The interactive report for a CEST analysis: summary page, palette selector and the download buttons.
    Save as `assets/screens/report-html-light.png` and `-dark.png`.

## The PDF report

The PDF report for an exchange analysis includes:

- a summary of the analysis and its fitted global parameters;
- profiles with fits and residuals of every fitted residue, first side by side and then one by one with the parameters;
- fitted parameters per step, with the source of each uncertainty marked;
- derived kinetics with their propagation method;
- statistics, grid scans and spectral density pages where they exist;
- the correlations of the fitted parameters, from the samples or, without any, as ChemEx recorded them from the covariance of the fit. ChemEx before 2026.9 recorded none, so such fits have no correlation matrix;
- residue review notes and flags from Pick CEST and Inspect Dispersion;
- provenance: ChemEx version, command, dates, seeds and the resoFlow commit;
- for spectra [processed from raw data](raw-data-processing.md) in resoFlow: source of the carrier positions, phases, windows, the NMRPipe version and its citation. A warning appears if the spectra do not all take their carriers from the same source.

Large reports are built in the background; the page shows progress and offers the download when ready. The SDM report is described in [Spectral density mapping](spectral-density-mapping.md#the-pdf-report).

## Publication plots

**Export plots** creates a ZIP of every publication plot, each as a 300 DPI PNG and a vector PDF, in the palette you chose: residue profiles, residuals, kinetics, distributions and one-dimensional scans.

## The reproducible archive

The reproducible archive is a ZIP of everything needed to check or repeat the analysis:

| Entry | Contents |
| --- | --- |
| `report.pdf` | The same PDF report as above, in the publication style |
| `fitted_parameters.csv`, `fitted_parameters.json` | Machine-readable results; the JSON includes covariance |
| `derived_kinetics.csv` | Derived quantities and how their errors were propagated |
| `spectra_processing.json` | Values, NMRPipe scripts and versions of the spectra processed in resoFlow, if there are any |
| `inputs/` | A verbatim copy of the experiment, parameter and method files |
| `chemex_output/` | The unmodified ChemEx output tree |
| `statistics/` | Replicate samples, diagnostics and grids |
| `data/` | Raw input profiles, if requested |
| `README.txt`, `MANIFEST.json` | Provenance, and a SHA-256 checksum for every entry |

The archive is deterministic: entries are sorted and carry a fixed timestamp, so the same run always produces the same file. Downloads use a signed link that expires after 60 seconds, so start the download as soon as it is offered.

## Other exports

| Export | Where |
| --- | --- |
| Peak-fitting results (CSV, PDF) | The spectrum's peak-fitting results. See [Peak fitting](peak-fitting.md#reading-the-results) |
| Statistics replicates (CSV, NPZ) and ChemEx report (PDF) | **Step Statistics** on the Results page. See [Results and statistics](results-and-statistics.md#step-statistics) |
| R1, R2 and hetNOE table (CSV) | **Results** of the relaxation analysis |
| SDM table (CSV) | **Results** of the SDM analysis |
| Residue picks, statuses, masks and notes (CSV, TOML) | Pick CEST and Inspect Dispersion |
| Structure figures and scripts | [Structure viewer](structure-viewer.md#exporting) |
| `method.toml` | The Methods tab, or **Logs** |
