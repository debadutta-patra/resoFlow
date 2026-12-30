# Spectral density mapping

Reduced spectral density mapping (RSDM) turns per-residue R1, R2 and heteronuclear NOE measured at one static field into J(0), J(ωN) and J(0.87ωH). It post-processes results resoFlow already has: no ChemEx, no container and no fitting. The mapping runs when you ask for it and returns at once.

For the equations, the tumbling-time estimate and the limits of the approximation, see [Relaxation and spectral density theory](../concepts/spectral-density-theory.md).

## What it needs

Three **completed** relaxation analyses in the same project, one each of R1, R2 and hetNOE, recorded at the same static field.

## Setting it up

1. In the project, choose **Add New Analysis** and pick **SDM**.
2. Open it and fill in the **Setup** step:

| Setting | Choices |
| --- | --- |
| **Sources** | The R1, R2 and hetNOE analyses. Each shows its 1H frequency, so a mismatch is visible before you run. |
| **R2 source type** | The R2 experiment (default), or R2,0 from a completed CPMG fit (see below). |
| **Constants** | `r_NH` (1.02 or 1.015 Å) and `Δσ` (−160, −170 or −172 ppm), or your own values. The choice is stored with the analysis. |
| **Variant** | The published convention that fixes the 0.87 factor. Currently `farrow1995`. |
| **Error method** | Analytic (default) or Monte Carlo. The analytic propagation is exact for Gaussian input errors because the map from rates to spectral densities is linear. Monte Carlo is a cross-check. |

3. Press **Run Mapping**. The **Results** step opens when the mapping is done. When the button is greyed out, point at it to see what is missing.

!!! danger "Fields must match"
    resoFlow refuses to map sources recorded at different fields, and refuses sources with no recorded B0. A 600 MHz R1 combined with an 800 MHz R2 gives J values that look reasonable and are wrong.

![Setup step of a spectral density mapping with its three sources, the constants and the error method](../assets/screens/sdm-setup-light.png#only-light)
![Setup step of a spectral density mapping with its three sources, the constants and the error method](../assets/screens/sdm-setup-dark.png#only-dark)

## Where R2 comes from

The **R2 experiment (echo decay)** is the default and the right choice unless you have a reason otherwise.

resoFlow can also take R2 from a completed **CPMG fit**, using ChemEx's fitted R2,0: the transverse rate with exchange removed by the fitted model.

| | Direct R2 experiment | R2,0 from a CPMG fit |
| --- | --- | --- |
| Exchange | Included, and lands on J(0) | Removed by the model |
| Depends on | The measurement only | The exchange model the CPMG fit assumed |
| Use when | You want the measurement as made, or have no CPMG data | You trust the CPMG fit and want J(0) free of exchange |

If the CPMG model is wrong, R2,0 is wrong in a way that is harder to notice than exchange showing up in J(0).

A multi-field CPMG fit stores one R2,0 per field. resoFlow uses the field that matches your R1 and hetNOE sources, and refuses, naming the available fields, if there is none.

## Reading the results

![Summary, residue table and the three spectral densities over the sequence](../assets/screens/sdm-densities-light.png#only-light)
![Summary, residue table and the three spectral densities over the sequence](../assets/screens/sdm-densities-dark.png#only-dark)

- **Summary.** τm, the number of residues mapped, flagged and excluded, the constants, the error method and the field.
- **Residue table.** The three densities of every residue. Scroll sideways for R1, R2, hetNOE, τc and the flags. A flag next to the name marks a flagged residue; **Flagged only** shows just those.
- **Spectral densities.** J(0), J(ωN) and J(0.87ωH) above each other on one residue axis. Click a point or a table row to choose a residue; it is ringed in every plot.
- **Correlation plot.** J(ωN) against J(0), with J(0) on the horizontal axis. Residues scatter along the fixed-τc line; displacement to the right suggests chemical exchange, and points below the line suggest fast internal motion. Points carry error ellipses because J(0) and J(ωN) are correlated.
- **Tumbling time.** τm is estimated from a straight-line fit through the residues, with every root of the resulting cubic and the reason for the chosen root shown.
- **Systematic band.** The error from the choice of `r_NH` and `Δσ`. It shifts all residues in the same direction, so it is not part of the error bars.

**Download Densities (CSV)** saves the table with all inputs, flags and exclusions.

!!! warning "Interpreting J(0)"
    Base RSDM assumes no chemical exchange. R1 and the NOE carry no exchange contribution, so any exchange lands entirely on J(0). A high J(0) fits microsecond–millisecond exchange as well as slow tumbling, and the mapping alone cannot tell them apart.

![J(ωN) against J(0) with the rigid-rotor curve, the fitted line and the roots for τm](../assets/screens/sdm-correlation-plot-light.png#only-light)
![J(ωN) against J(0) with the rigid-rotor curve, the fitted line and the roots for τm](../assets/screens/sdm-correlation-plot-dark.png#only-dark)

## The hetNOE filter

Residues whose hetNOE is below a cutoff are excluded from summaries. **The default cutoff is 0.65.** Low hetNOE marks flexible tails and loops: their J(0.87ωH) carries a large error, and they should not set an overall tumbling time for the folded core.

Set the cutoff in the **Keep hetNOE ≥** box above the summary, or leave it blank to switch the filter off. Changes apply immediately, without a re-run. Filtered residues stay in the table and the CSV with their J values and a reason naming the measured hetNOE and the cutoff.

## Excluding residues

Each row has an eye toggle. Excluding a residue omits it from the trimmed means, the τc estimate and the flag counts, and marks it in the CSV and the PDF report. Exclusions apply immediately and survive re-runs.

- A residue's own J values never change when another is excluded: each residue is solved independently.
- The `elevated_j0` and `reduced_j0` flags can change, because they compare each residue with the rest.

## Flags

A residue missing from any source is excluded automatically, with a specific reason such as `missing hetNOE`. A mapped residue may carry advisory flags:

| Flag | Meaning |
| --- | --- |
| `negative_noe` | The hetNOE is negative. Valid for flexible regions, but J(0.87ωH) then has a very large relative error. |
| `low_noe_precision` | The NOE error dominates J(0.87ωH). Treat that value as indicative. |
| `negative_j` | A spectral density came out negative: usually inconsistent rates, a field mismatch or over-subtracted Rex. |
| `elevated_j0` | J(0) well above the trimmed mean: the expected signature of exchange. |
| `reduced_j0` | J(0) well below the trimmed mean: the expected signature of fast internal motion. |

## The PDF report

**Report (PDF)** creates a PDF with, each on its own page: spectral densities against residue; measured R1, R2 and hetNOE; R2/R1 with its trimmed mean; R1·R2 with a trimmed mean and ±2σ band; the correlation plot; and the per-residue table with flags and exclusions.

R2/R1 is not free of exchange, since Rex raises R2. R1·R2 largely cancels the effect of diffusion anisotropy, so a residue above its trimmed mean points to exchange rather than orientation.

## Exchange correction (experimental)

!!! warning "Experimental, off by default"
    The correction is available only when the server sets `RESOFLOW_ENABLE_EXPERIMENTAL_SDM_REX=true`. When it is off, the controls are hidden and the API refuses correction requests. When it is on, every plot, table, CSV and report from a corrected analysis is marked **Experimental**.

Two corrections are offered:

1. **Rex subtraction from a CPMG run**: the fitted per-residue Rex is subtracted from R2 before mapping.
2. **Multi-field consistency**: add R1, R2 and hetNOE at further static fields in the Rex panel. resoFlow fits one shared J(0) and per-field J(ωN) and J(0.87ωH), and reports a per-residue p-value; small values point to exchange. Each extra field must differ from the others.

See [Relaxation and spectral density theory](../concepts/spectral-density-theory.md#the-multi-field-exchange-test) for what this test can and cannot detect.
