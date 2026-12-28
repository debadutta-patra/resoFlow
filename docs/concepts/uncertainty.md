# Uncertainty

A fitted value is only useful with an honest uncertainty. resoFlow can compute uncertainties several ways and follows one fixed rule to decide which it reports, so a number in a table or report always says where its error came from.

## Ways to estimate uncertainty

| Method | How it works | Strengths | Limits |
| --- | --- | --- | --- |
| **Covariance** | From the curvature of χ² at the minimum (the inverse of the Jacobian product) | Free; comes with every least-squares fit | Assumes a locally quadratic χ² and Gaussian errors; symmetric by construction |
| **Grid profile** | From where profiled χ² rises by a set amount (Δχ²) along a grid axis | Captures asymmetric, non-quadratic minima | Only for parameters on a grid axis; resolution set by the grid |
| **Monte Carlo (MC)** | Adds synthetic noise to the best-fit profiles and refits many times | Propagates the stated errors through the full model | Trusts the stated errors; costs one refit per replicate |
| **Bootstrap (BS)** | Resamples points with replacement within each profile and refits | Does not rely on the stated errors | Costs one refit per replicate |
| **Nucleus bootstrap (BSN)** | Resamples whole profiles, grouped by nucleus, and refits | Reflects scatter between residues in a global fit | Needs enough residues |
| **MCMC** | Samples the posterior distribution with an ensemble sampler | Full distributions, including correlations and asymmetry | Needs a long enough chain; the bounds act as the prior |

## Which uncertainty resoFlow reports

When more than one estimate exists for a parameter, the report and the archive use the first available in this order:

1. **GRID**: the Δχ² interval from a one-dimensional grid profile. It can be asymmetric. With ChemEx 2026.9 it is used only if the grid encloses the interval on both sides, and only for the value found on the grid: a later step that fits the parameter again has its own error.
2. **RESAMPLED**: percentile intervals from Monte Carlo, bootstrap or MCMC samples (16th–84th and 2.5th–97.5th percentiles).
3. **COVARIANCE**: the symmetric standard error from the fit's covariance matrix.
4. **NONE**: shown explicitly as unavailable.

Every uncertainty in them carries a marker naming its source. The cards and the residue table on the Results page show the covariance errors of the fit; **Step Statistics** there shows those from samples.

A parameter can have several values in one step, one for each static field, temperature or concentration. Each has its own error, taken from the samples, grid profile or covariance of that same value.

## Derived quantities

kAB, kBA, τA and τB are computed from kex and pB. Their errors are propagated:

1. from resampled samples when they exist, by evaluating the quantity for each sample, which handles non-Gaussian distributions;
2. otherwise from the full covariance of kex and pB, by first-order expansion, with the correlation that ChemEx 2026.9 records for the fit;
3. otherwise by independent quadrature, labelled as such because it ignores the correlation between kex and pB. This is the case for fits made with older ChemEx versions, and when the errors of kex and pB come from a grid.

## Change in ChemEx 2026.9

Since resoFlow moved to ChemEx 2026.9, covariance standard errors come straight from the covariance matrix. They are no longer multiplied by the square root of the reduced χ². When reduced χ² is above 1, reported errors are therefore smaller than in older runs; below 1, they are larger. Runs made with ChemEx 2026.6 keep their original values and labels. See [Reproducibility and provenance](reproducibility.md).

Statistics are named by what they are: Monte Carlo and bootstrap give percentile intervals (`percentile_68_lower`, `percentile_68_upper`), MCMC gives credible intervals (`credible_interval_68_lower`, `credible_interval_68_upper`).

## Choosing what to run

- **For a first look**, covariance errors are enough.
- **For reported values**, add Monte Carlo or bootstrap with about 100 replicates, using the **Final statistics step (MC + BS)** template, or grid profiles for the key parameters.
- **For strongly correlated or asymmetric parameters**, such as kex and pB from one field, use MCMC or a two-dimensional grid and look at the joint distribution.
- **When reduced χ² is far from 1**, fix the error model first. Every method above inherits a bad error estimate in some way.

## MCMC diagnostics

An MCMC summary is only as good as its chain. resoFlow shows the effective sample size and the Monte Carlo standard error, and withholds summaries when the chain is shorter than 50 autocorrelation times. The bounds you set on the Parameters tab are the prior support, so set them deliberately.

## Errors in relaxation analyses

R1, R2 and hetNOE analyses have their own choices of noise model (lineshape covariance, duplicate delays, spectral baseline, or residual scaling) and uncertainty method (covariance, parametric Monte Carlo, residual or case bootstrap, MCMC). See [Relaxation](../user-guide/relaxation.md).

## Further reading

- Press, W. H. et al. (2007) *Numerical Recipes*, 3rd ed., chapter 15: Modeling of Data. Cambridge University Press.
- Foreman-Mackey, D., Hogg, D. W., Lang, D. & Goodman, J. (2013) emcee: the MCMC hammer. *PASP* **125**, 306–312.
