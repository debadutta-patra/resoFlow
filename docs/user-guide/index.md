# User guide

One page per screen or task in the resoFlow web app. Each page says what the screen is for, how to use it, and where to read the science behind it.

## Getting around

- The sidebar leads to the dashboard, the runs and the sections of the open project. On a phone it is behind the menu button.
- Each browser tab is named after its page: the project, spectrum, analysis or run. This tells several open analyses apart.
- With the keyboard, the first press of ++tab++ on a page offers **Skip to main content**, which passes over the sidebar.

## Working with data

| Page | Use it to |
| --- | --- |
| [Accounts and signing in](accounts.md) | Register, sign in, and (for admins) approve accounts |
| [Dashboard](dashboard.md) | See active runs, projects and recent analyses |
| [Projects and spectra](projects-and-spectra.md) | Create or import a project and describe its spectra |
| [Processing raw data](raw-data-processing.md) | Turn a raw Bruker pseudo-3D experiment into a spectrum (experimental) |
| [Peak fitting](peak-fitting.md) | Fit lineshapes to get per-residue intensities in every plane |

## Analyses

| Page | Use it to |
| --- | --- |
| [Relaxation (R1, R2, hetNOE)](relaxation.md) | Fit decay rates or NOE ratios |
| [Spectral density mapping](spectral-density-mapping.md) | Turn single-field R1, R2 and hetNOE into J(ω) values |
| [CPMG analysis](cpmg-analysis.md) | Fit relaxation dispersion with ChemEx |
| [CEST analysis](cest-analysis.md) | Fit CEST or D-CEST profiles with ChemEx |
| [Combined exchange analysis](exchange-analysis.md) | Fit CEST and CPMG data together in one ChemEx job |

## The ChemEx workspace

CPMG, CEST and combined exchange analyses share the same workspace.

| Page | Use it to |
| --- | --- |
| [Parameters tab](parameters.md) | Set starting values and bounds |
| [Methods tab](methods.md) | Build the fitting steps, searches and statistics |
| [Running and monitoring fits](running-fits.md) | Start, follow and stop a fit |
| [Results and statistics](results-and-statistics.md) | Read fitted values, uncertainties and diagnostics |

## After fitting

| Page | Use it to |
| --- | --- |
| [Structure viewer](structure-viewer.md) | Map per-residue results onto a protein structure |
| [Reports and export](reports-and-export.md) | Create PDF reports, archives and exports |
