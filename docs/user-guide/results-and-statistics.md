# Results and statistics

The Results page shows what the last completed ChemEx run found: per-residue fits, fitted parameters with uncertainties, derived kinetics and diagnostics. It reads a results bundle that resoFlow builds once when the run finishes.

For how uncertainties are computed and which one is reported, see [Uncertainty](../concepts/uncertainty.md).

## Choosing what to view

- **Step** selects the method step. Multi-step methods commit results per step; usually you want the last one.
- **Single** shows one residue's fitted profile or dispersion curve in detail. **Thumbnails** shows all residues as small multiples; click one to open it.
- Filter residues by name, for example `55N`.

The residue table lists each residue's **Δω** with its uncertainty, **R₂**, and **Red. χ²**.

If a step has data at several temperatures or concentrations, ChemEx fits separate values at each of them. The kinetics cards, the residue table, the plots and the report then show every value with its conditions, for example `25.0 °C`. The reduced χ² belongs to all conditions together.

![CEST results with the thumbnails of all residues beside the residue table](../assets/screens/results-thumbnails-light.png#only-light)
![CEST results with the thumbnails of all residues beside the residue table](../assets/screens/results-thumbnails-dark.png#only-dark)

## Reading a fit

- **Reduced χ²** near 1 means the model describes the data within their errors. Much larger values mean the model, the starting point or the errors are wrong. Much smaller values usually mean the errors are overestimated.
- Look at the residuals as well as χ²: a systematic pattern means the model misses something even when χ² looks acceptable.
- A parameter marked **at bound** was stopped by one of its bounds. Its value is set by the bound, not by the data; widen the bound or reconsider the model.

## Parameter status

| Status | Meaning |
| --- | --- |
| **Fitted** | Varied in this step |
| **Fixed** | Held constant in this step |
| **Derived** | Computed from other parameters by the model |
| **At bound** | Fitted, but stopped by a bound: within 1% of the allowed range from it, and its 95% interval reaches it. A value without an error must sit on the bound |
| **Not in model** | Not part of the chosen kinetic model |

## Derived kinetics

`KEX_AB` and `PB` give the rates and lifetimes. The kinetics cards show the first three; the report and the archive have all four:

| Quantity | Definition |
| --- | --- |
| Forward rate kAB | kex × pB |
| Reverse rate kBA | kex × (1 − pB) |
| Minor-state lifetime τB | 1 / kBA |
| Major-state lifetime τA | 1 / kAB |

The errors on the cards and in the residue table are those from the covariance of the fit. For asymmetric errors, open **Step Statistics** or the report.

In the report and the archive, errors are propagated from Monte Carlo, bootstrap or MCMC samples when they exist, otherwise from the full covariance of kex and pB, and only as a last resort by independent quadrature (labelled as such). The last applies to fits made with ChemEx before 2026.9, which did not record the correlation of kex and pB, and to errors from a grid.

![Kinetics cards with kex, pB, kAB, kBA and τB, and the fit quality](../assets/screens/results-kinetics-light.png#only-light)
![Kinetics cards with kex, pB, kAB, kBA and τB, and the fit quality](../assets/screens/results-kinetics-dark.png#only-dark)

## Step statistics

**Step Statistics** opens the uncertainty analyses of the selected step: Monte Carlo, bootstrap, nucleus bootstrap and MCMC.

- Each parameter shows its deterministic value and the distribution summary: median and percentile intervals.
- **Joint** and **marginal** distribution plots open from the parameter table, for any pair of parameters. The covariance method of R1, R2 and hetNOE analyses has no samples, so these plots show the normal distribution that its errors and correlations stand for.
- Cards show kex, pB, kAB, kBA and τB with their errors from the samples.
- If only some replicates succeeded, the summary is withheld and marked **Partial Replicates Retained — Summary Withheld**.

Downloads: **Download Replicates (.csv)**, **Download Archive (.npz)** and **Download ChemEx Report (.pdf)**.

The **Exchange Regime** badge beside the cards compares kex with |Δω| using α = kex / |Δω|: below 0.5 is slow exchange, 0.5–2.0 intermediate, above 2.0 fast.

!!! note "Regime badge assumptions"
    The badge converts Δω from ppm to Hz assuming 15N at 600 MHz, whatever your data, and uses the first residue that has a Δω. Treat it as a rough guide; see [Chemical exchange in NMR](../concepts/chemical-exchange.md#exchange-regimes) for the definitions.

### MCMC diagnostics

| Diagnostic | Meaning |
| --- | --- |
| **Effective Sample Size (ESS)** | Number of independent samples the chain is worth |
| **MCSE (Mean)** | Monte Carlo standard error of the posterior mean |
| **Prior Bounds** | The bounds used as the prior support. Set them on the Parameters tab |
| **Chain Length Recommendation** | Whether the chain is long enough. Summaries are withheld when the chain is shorter than 50 autocorrelation times |

![Step statistics with the Monte Carlo and bootstrap distributions of the fitted parameters](../assets/screens/results-statistics-light.png#only-light)
![Step statistics with the Monte Carlo and bootstrap distributions of the fitted parameters](../assets/screens/results-statistics-dark.png#only-dark)

## Grid landscape

When a step ran a grid search, the χ² landscape shows the profiled χ² over each pair of grid axes, with the committed minimum. Choose the two parameters under **X** and **Y**; on the Methods tab, choose the **Axis pair**. If the experiments differ in temperature or concentration, each set of conditions has its own axes and landscape, such as `KEX_AB, T->25.0C`. A landscape from a previous method is drawn dashed.

![Grid landscape of a step over KEX_AB and PB with its minimum](../assets/screens/results-grid-light.png#only-light)
![Grid landscape of a step over KEX_AB and PB with its minimum](../assets/screens/results-grid-dark.png#only-dark)

A minimum on the edge of the grid means the true minimum may lie outside the scanned range; the Methods tab warns about this.

## Comparing steps and runs

The method comparison view lists each residue's results across steps, so you can see what a refinement or statistics step changed.

## Run provenance

**Run Provenance & Execution Details** shows the ChemEx version, the date and the command of the run, and the seed of each random step. ChemEx's own record, which also lists the input files, is `Output/run_info/run.toml` in the run folder, and `chemex_output/run_info/run.toml` in the [reproducible archive](reports-and-export.md#the-reproducible-archive). See [Reproducibility and provenance](../concepts/reproducibility.md).
