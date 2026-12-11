# Relaxation (R1, R2, hetNOE)

R1 and R2 analyses fit a mono-exponential decay to each residue's intensities across the relaxation delays. A hetNOE analysis computes the ratio of saturated to unsaturated intensities. All three read peak intensities from spectra you have already fitted.

## Before you start

- Fit the peaks of every spectrum the analysis will use. See [Peak fitting](peak-fitting.md).
- Set each spectrum's experiment type and plane list: a VD list for `T1`, a VC list and delay for `T2`, the plane order for `hetNOE`. See [Describing a spectrum](projects-and-spectra.md#describing-a-spectrum).

## Pages of a relaxation analysis

| Page | Contents |
| --- | --- |
| **General Information** | Analysis metadata and its source spectra |
| **Fit Parameters** | Source spectra, delay values, noise model and uncertainty method |
| **Results** | Fitted rates or ratios per residue, with fit and observed-intensity plots |
| **Analysis Log** | The backend log of the run |

## Choosing the noise model

The noise model says where each intensity's error comes from. The options, in order of preference:

| Option | Source of the error |
| --- | --- |
| **Lineshape Covariance** | Per-residue, per-plane amplitude errors from peak fitting, with a fallback when they are missing |
| **Duplicate Delay Pooled Variance** | Pooled variance of repeated delays, combined as the larger of the duplicate and lineshape errors |
| **Spectral Baseline RMSD** | Noise estimated from the spectrum's baseline |
| **Residual Variance Scaling (χ²red = 1)** | Errors inflated so the fit's reduced χ² is 1. This absorbs systematic error into the error bars, so use it only when nothing else is available. |

## Choosing the uncertainty method

| Option | What it does |
| --- | --- |
| **Covariance (LSQ)** | Asymptotic errors from the fit's covariance matrix (Fisher information) |
| **Parametric Monte Carlo** | Refits synthetic datasets built from the best fit plus noise |
| **Residual Bootstrap** | Refits datasets built by resampling the residuals |
| **Case Resampling Bootstrap** | Refits datasets built by resampling the data points |
| **Markov Chain Monte Carlo (emcee)** | Samples the posterior distribution of the parameters |

See [Uncertainty](../concepts/uncertainty.md) for when each is appropriate.

## Running and re-running

- **Run Analysis** starts the fit.
- **Rerun Analysis** replaces existing results after a completed or failed run.
- **Restore Backup** brings back the previous run's results.

!!! example "Screenshot placeholder · `relaxation-results`"
    An R2 analysis **Results** page: rates against residue number, and the decay fit for one selected residue.
    Save as `assets/screens/relaxation-results-light.png` and `-dark.png`.

## Excluding residues

Each results row has an eye toggle. An excluded residue is left out of summaries and marked in exports, and keeps its fitted values.

## What uses these results

Completed R1, R2 and hetNOE analyses at one static field are the inputs to [Spectral density mapping](spectral-density-mapping.md). Fitted rates can also be mapped onto a structure in the [Structure viewer](structure-viewer.md).
