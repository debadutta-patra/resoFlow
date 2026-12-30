# Reports and export

resoFlow produces four kinds of output from a completed analysis: an interactive report in the browser, a PDF report, a ZIP of publication plots, and a reproducible archive of the whole run.

## The interactive report

**Interactive Report**, at the top of a completed analysis, shows the same content as the PDF in the browser. It is available for CPMG, CEST, combined exchange, R1, R2, hetNOE and SDM analyses.

- **Palette**: choose the colours of the plots before you download. The default is the colour-blind-safe Okabe–Ito palette; **Custom Primary Color** takes a colour of your own.
- **Data Model (JSON)** shows the values behind the report, for use in your own scripts. **HTML Report** goes back.
- **Print**, **Export All Plots** and **Download PDF** are at the top right.

![Interactive report of a CEST analysis with the palette selector and the download buttons](../assets/screens/report-html-light.png#only-light)
![Interactive report of a CEST analysis with the palette selector and the download buttons](../assets/screens/report-html-dark.png#only-dark)

## The PDF report

Create it with **Download PDF** on the report page, or with **Report (PDF)** on the Results page. The report for an exchange analysis includes:

- a summary of the analysis and its global parameters. A fit with several steps has an overview of them, then a section for each step;
- fitted parameters, with the status of each and the source of its uncertainty;
- derived kinetics with their propagation method;
- an index of all residues with their values and [quality flags](#quality-flags);
- profiles with fits and residuals of every fitted residue, first side by side and then one by one with the parameters;
- the distribution of every fitted parameter, and the [correlations](#correlations) between them;
- grid scans, if the method has any;
- residue review notes and flags from Pick CEST and Inspect Dispersion;
- provenance: resoFlow and ChemEx versions, kinetic model, static fields, minimizer, the degrees of freedom of every residue, and SHA-256 hashes of the input files. For the command and the date, see [Run provenance](results-and-statistics.md#run-provenance);
- for spectra [processed from raw data](raw-data-processing.md) in resoFlow: source of the carrier positions, phases, windows, the NMRPipe version and its citation. A warning appears if the spectra do not all take their carriers from the same source.

No list is shortened, so the report of a fit with many residues is long. It is built in the background; the page shows progress and starts the download when it is ready. The SDM report is described in [Spectral density mapping](spectral-density-mapping.md#the-pdf-report).

## Reading the report

### Values and errors

A value is rounded to its error. A small letter after it names the source of the error: ᵍ grid, ᵐ resampling (Monte Carlo, bootstrap or MCMC), ᶜ covariance, and * for a value without an error. See [Uncertainty](../concepts/uncertainty.md#which-uncertainty-resoflow-reports) for the order in which they are used, and [Parameter status](results-and-statistics.md#parameter-status) for *FITTED*, *FIXED*, *DERIVED* and *AT_BOUND*.

If one side of an error is less than a thousandth of the other, it is printed as 0. A rate at its bound of zero reads 0 +44/−0.

If a step has data at several temperatures or concentrations, every value is listed with its conditions, for example *25.0 °C*.

### Quality flags

| Flag | Meaning |
| --- | --- |
| **χ²ᵣ=…** | The reduced χ² is below 0.5 or above 2 |
| **At Bound** | Δω, R₂ᴬ or R₂ᴮ was stopped by one of its bounds, at any static field or temperature |
| **No Δω err** | Δω was fitted but has no error |
| **High Δω err** | The error of Δω is more than half of its value |
| **High Rate err** | R1, R2 and hetNOE analyses: the error is more than 40% of the rate |

### Correlations

The correlation matrix and the table of couplings below it come from the samples if the step has Monte Carlo, bootstrap or MCMC statistics. Without samples they show what ChemEx recorded from the covariance of the fit (*Covariance-Derived*).

There is no matrix if nothing was recorded: for fits made with ChemEx before 2026.9, and for R1, R2 and hetNOE analyses with covariance errors.

The matrix shows at most the 20 most strongly coupled parameters. The table lists the six strongest pairs with |r| ≥ 0.40 from samples, or |r| ≥ 0.25 from the covariance, and says how many there are in all.

### Partial Resolution Warning

This warning appears if the fit has resampling statistics, but some fitted parameters were not among the samples. It lists them with their residues. Their errors come from the covariance, so do not compare them directly with the others.

## Reports made with older versions

An update of resoFlow can correct how results are read. Reports are therefore made again when you next open or download them; the fit itself is not repeated. Files you have already downloaded stay as they are.

!!! warning "Download reports and archives from resoFlow 2026.12.0 again"
    - **Correlation matrix**: without samples, the matrix and the table of couplings showed typical values for each kind of parameter, not those of your fit. Do not use them.
    - **Errors of pB** from resampling, MCMC or a grid were wrong.
    - **Errors of kAB, kBA, τA and τB** ignored the correlation of kex and pB: in reports of fits without samples, and in every archive.
    - **Grids of ChemEx 2026.9**: kex, pB and other scanned parameters had no error, or not the one of the grid.
    - **Missing residues**: the detailed profiles, degrees of freedom, distributions and grid scans of larger fits were incomplete.

    The [Changelog](../reference/changelog.md) lists every correction.

## Publication plots

**Export All Plots** on the report page creates a ZIP of every publication plot, each as a 300 DPI PNG and a vector PDF, in the palette you chose: residue profiles, residuals, kinetics, distributions and one-dimensional scans. If a parameter has values at several temperatures or concentrations, each has its own plot, with the conditions in the file name. SDM analyses have no plot archive; their plots are in the report.

## The reproducible archive

**Download Output (ZIP)**, on the Results page of CEST, CPMG and combined exchange analyses, creates the reproducible archive. It holds everything needed to check or repeat the analysis:

| Entry | Contents |
| --- | --- |
| `report.pdf` | The same PDF report as above, in the publication style |
| `fitted_parameters.csv` | Every parameter of the fit, global and per residue: value, 68% and 95% errors, unit, status and source of the error |
| `fitted_parameters.json` | Global parameters and derived kinetics with the same details, the degrees of freedom and the software versions |
| `derived_kinetics.csv` | kAB, kBA, τA and τB, and how their errors were propagated |
| `spectra_processing.json` | Values, NMRPipe scripts and versions of the spectra processed in resoFlow, if there are any |
| `inputs/` | A verbatim copy of the experiment, parameter and method files |
| `chemex_output/` | The unmodified ChemEx output tree |
| `statistics/` | Replicate samples, diagnostics and grids |
| `data/` | Raw input profiles. Only in archives requested through the [REST API](../developer/rest-api.md) with `include_data` |
| `README.txt`, `MANIFEST.json` | What the archive holds and a command that checks it, and a SHA-256 checksum for every other entry |

Errors in these files are the same as in the report. pB is in percent, as the `unit` column says. If a fit has several temperatures or concentrations, each has its own row, named for example `kex_ab, T->25.0C`.

The archive is deterministic: entries are sorted and carry a fixed timestamp, so the same run always produces the same file. The download uses a signed link that works once and expires after 60 seconds.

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
