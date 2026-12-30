# CPMG analysis

A CPMG analysis fits relaxation dispersion data with ChemEx. resoFlow builds the ChemEx experiment files from your spectra, helps you screen residues and choose starting values, runs the fit and presents the results.

For the science, see [CPMG relaxation dispersion](../concepts/cpmg.md). For a guided first run, see the [CPMG walkthrough](../get-started/cpmg-walkthrough.md).

## The workspace

The bar across the top lists the steps of the analysis in order. It shows how far each step is and marks the one to go on with. See [The step bar](running-fits.md#the-step-bar).

| Page | Purpose |
| --- | --- |
| **Experiments** | Choose spectra and the ChemEx module, and generate experiment files |
| **Inspect Dispersion** | Screen each residue's R2,eff curve before fitting |
| **Parameters** | Starting values and bounds. See [Parameters tab](parameters.md) |
| **Methods** | Fitting steps, searches and statistics. See [Methods tab](methods.md) |
| **Logs** | Live log of the running or most recent fit |
| **Results** | Fitted values and diagnostics. See [Results and statistics](results-and-statistics.md) |

The row above the steps holds **Fit mode** (Global or Individual), **Starting values**, **Save**, **Run ChemEx** and **Stop Run**. See [Running and monitoring fits](running-fits.md).

## Experiments

1. **Select spectra.** Choose the CPMG spectra to fit, typically one per static field. Each must have fitted peaks and a plane list.
2. **Choose the ChemEx module.** Pick the module that matches your pulse sequence. resoFlow offers 18 CPMG modules, including its own relaxation-compensated `cpmg_15n_rc`. See [Experiments](../experiments/index.md).
3. **Set the experiment settings** for each spectrum:

| Setting | Meaning |
| --- | --- |
| **Kinetic Model** | The exchange model, `2st` by default. See [How ChemEx models the data](../concepts/chemex-models.md). |
| **Carrier Position (ppm)** | The carrier of the observed nucleus |
| **Constant-Time Delay** (`time_t2`, s) | Total CPMG relaxation delay |
| **P-Element Delay** (`taub`, s) | Only for modules that use it, such as `cpmg_15n_rc` |
| **Max Cycles** (`ncyc_max`) | Only for modules that need it, such as the `_0013` variants and `cpmg_15n_rc` |
| **t_zeta** (s) | Only for modules that use it |
| **Temperature (K)** | Sample temperature |
| **Intensity** | Peak **Height** or fitted **Amplitude** |
| **Uncertainty Error Mode** | **Duplicates**: estimate errors from repeated CPMG frequencies. **File**: use the peak-fitting errors. |

4. **Generate** the experiment files and open the preview to check them, in particular the cycle counts and `time_t2`.

A **Single Static Field** notice appears when all spectra share one field.

![CPMG Experiments step with one spectrum selected, its settings and the generated experiment file](../assets/screens/cpmg-experiments-light.png#only-light)
![CPMG Experiments step with one spectrum selected, its settings and the generated experiment file](../assets/screens/cpmg-experiments-dark.png#only-dark)

!!! note "Record several B0 fields"
    The example shows one field, to keep it short. For a real study, record CPMG data at two or more static fields and fit them together. One field cannot separate pB from |Δω|, so its values can look precise and still be wrong. See [Why two fields help](../concepts/cpmg.md#why-two-fields-help).

## Inspect Dispersion

Inspect Dispersion shows each residue's R2,eff against νCPMG for every field, so you can decide which residues to fit before running ChemEx.

### Screening statistics

| Statistic | Definition |
| --- | --- |
| **Rex** | Mean R2,eff at the lowest νCPMG minus mean R2,eff at the highest νCPMG, per field. Its error propagates the reported point errors. Rex is signed and may be negative. |
| **Dup ÷ σ** | Pooled standard deviation of repeated νCPMG points divided by the RMS of their reported errors. A residue is flagged when this ratio exceeds the **Duplicate factor** (default 3), meaning its reported errors are too small. |

A bar chart shows Rex along the sequence with a draggable **Rex cutoff** (default 2.0 s⁻¹). **Exclude residues below cutoff** excludes every residue under it in one step.

### Reviewing residues

Step through residues with the arrow keys and set a status for each:

| Status | Key | Meaning |
| --- | --- | --- |
| Accepted | ++enter++ | Fit this residue; moves to the next residue |
| No exchange | ++n++ | No exchange contribution visible |
| Excluded | | Leave out of the fit. This is the same exclusion as on the Parameters tab |

Notes and flags on a residue are saved with the analysis and copied into the report. Use the export button to download picks, statuses and notes as CSV or TOML.

### Seeding |Δω| from Rex

**Seed |Δω| from Rex** estimates a starting chemical shift difference from the fast-exchange approximation Rex ≈ pA·pB·Δω²/kex. You give ranges for `kex` and `pB`, and resoFlow shows the |Δω| range they imply. If the analysis also has CEST picks, resoFlow checks whether the CEST Δω falls inside that range, within the **CEST tolerance**.

After a fit, the fitted curves are drawn over the data with their residuals.

![Inspect Dispersion for one residue, with the Rex bar chart and its cutoff line above and the residue list beside the curve](../assets/screens/cpmg-inspect-dispersion-light.png#only-light)
![Inspect Dispersion for one residue, with the Rex bar chart and its cutoff line above and the residue list beside the curve](../assets/screens/cpmg-inspect-dispersion-dark.png#only-dark)

## Parameters, Methods and running

The rest of the workflow is shared with CEST and combined exchange analyses:

- [Parameters tab](parameters.md): check `PB`, `KEX_AB` and per-residue values. resoFlow warns when `DW_AB` starts at 0 ppm and offers a quick fix of 2.0 ppm, because a CPMG fit has no gradient in `DW_AB` at exactly 0.
- [Methods tab](methods.md): the **GRID → TRF refine (CPMG)** and **2-state CPMG** templates are good starting points.
- [Running and monitoring fits](running-fits.md).

!!! note "The sign of Δω"
    CPMG data determine |Δω| but not its sign. resoFlow treats CPMG `DW_AB` as a magnitude in results and in the structure viewer. CEST data, or a combined exchange analysis, can fix the sign.
