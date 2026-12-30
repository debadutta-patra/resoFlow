# Relaxation (R1, R2, hetNOE)

R1 and R2 analyses fit a mono-exponential decay to each residue's intensities across the relaxation delays. A hetNOE analysis computes the ratio of saturated to unsaturated intensities. All three read peak intensities from spectra you have already fitted.

## Before you start

- Fit the peaks of every spectrum the analysis will use. See [Peak fitting](peak-fitting.md).
- Set each spectrum's experiment type and plane list: a VD list for `T1`, a VC list and delay for `T2`, the plane order for `hetNOE`. See [Describing a spectrum](projects-and-spectra.md#describing-a-spectrum).

## Steps of a relaxation analysis

The bar across the top lists the steps from left to right, says how far each one is and marks the one to go on with. See [The step bar](running-fits.md#the-step-bar).

| Step | Contents |
| --- | --- |
| **Spectra** | The source spectra and the plane filter |
| **Fit Parameters** | Peak height or volume, noise model, uncertainty method and number of workers |
| **Logs** | The log of the run, and what to check when it failed |
| **Results** | Summary, residue table, the decay of the chosen residue and the values over the sequence |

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
- After a completed or failed run, **Run Analysis** asks first, because the new run replaces the results.
- **Restore previous results** brings back the results of the run before.

When **Run Analysis** is greyed out, point at it to see why.

## Reading the results

- **Summary.** The number of residues, the median and the 10–90 % range, and for R1 and R2 the median reduced χ². For hetNOE it counts the residues below 0.65, the default limit of [spectral density mapping](spectral-density-mapping.md#the-hetnoe-filter).
- **Residue table.** Click a row to show that residue. Click a column header to sort, and type a number or name to filter.
- **Decay.** Measured intensities against the relaxation delay in milliseconds, with the fitted curve and the residuals below it. A hetNOE is a ratio of two intensities, so it has no decay.
- **Values over the sequence.** Click a point to open that residue.

**Error bars** sets which errors the table, the plots and the summary use. **Colors** below the table changes the colours of the plots. Both are saved with the analysis.

**Download Rates (CSV)** (**Download Ratios (CSV)** for hetNOE) saves the table. **Report (PDF)** creates a report with the decay of every residue; this can take half a minute.

![R2 results: residue table, the decay of one residue with its fit, and R2 over the sequence](../assets/screens/relaxation-results-light.png#only-light)
![R2 results: residue table, the decay of one residue with its fit, and R2 over the sequence](../assets/screens/relaxation-results-dark.png#only-dark)

## Filtering planes

A pseudo-3D relaxation spectrum holds one plane per delay, and the fit reads one intensity per plane from the peak fitting. A corrupted plane — a half-acquired point, a spectrum where the peak moved off the box — otherwise drags the whole decay.

**Spectra** lists each selected spectrum's planes with their delay times. Click a plane to exclude it; it leaves both the delay list and the intensity list, so the remaining points stay paired. Excluding every plane of a spectrum leaves that spectrum contributing nothing to the decay, and the log says so.

The plane index here is the plane index of the peak fit and of the vd/vc list, so a plane means the same thing in all three places. Exclusions are saved with the analysis and copied into `results.json` as `excluded_planes`, alongside the assignments that were skipped.

## Excluding residues

Each results row has an eye toggle. The exclusion is saved with the analysis, and on the next run the residue is **left out of the fit entirely**: it is not given a rate, and the log names it. Until you rerun, existing results keep their fitted values and the excluded residue is hidden from summaries and marked in exports.

Residues are matched by number, never by text: `23`, `23N` and `G23` name the same residue, and `A23` is a different one. A residue left with fewer than three delay points after filtering has nothing to fit, so it is skipped with a log line instead of failing the run.

## What uses these results

Completed R1, R2 and hetNOE analyses at one static field are the inputs to [Spectral density mapping](spectral-density-mapping.md). Fitted rates can also be mapped onto a structure in the [Structure viewer](structure-viewer.md).
