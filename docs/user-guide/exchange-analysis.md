# Combined exchange analysis

A combined exchange analysis fits CEST and CPMG data from the same project in one ChemEx job, with one shared set of kinetic parameters and per-residue shifts and rates. Joint fitting uses CEST's sensitivity to slow exchange and the sign of Δω together with CPMG's sensitivity to faster exchange.

For when this helps, see [Fitting strategy](../concepts/fitting-strategy.md#combining-cest-and-cpmg).

## The workspace

| Page | Purpose |
| --- | --- |
| **Experiments** | Two setup sections: **CEST Experiments Setup** and **CPMG Experiments Setup**, each with its own spectra and ChemEx module |
| **Pick CEST / Inspect Dispersion** | Pick CEST dips and screen CPMG curves |
| **Parameters** | Global kinetic settings and per-residue values shared by both datasets |
| **Methods** | Fitting steps, searches and statistics |
| **Logs** and **Results** | As for CEST and CPMG analyses |

## Setting it up

1. Create the analysis with type **Combined Exchange**.
2. On **Experiments**, select the CEST spectra and choose the CEST module, then select the CPMG spectra and choose the CPMG module. Set the **Kinetic Exchange Model** once for both.
    - **T-Relax** and **Carrier** of the CPMG section are used for spectra that have no value of their own. A spectrum's own values are shown below its name.
    - Each section has its own error mode. For CPMG it is **Duplicates** by default, as in a CPMG analysis: the *scatter* estimate used for CEST takes the shape of a short dispersion curve for noise.
3. Generate the experiment files. resoFlow writes one experiment file per spectrum and runs them as a single ChemEx job.
4. Review residues on **Pick CEST** and **Inspect Dispersion**. See [Pick CEST](cest-analysis.md#pick-cest) and [Inspect Dispersion](cpmg-analysis.md#inspect-dispersion).

![Experiments step of a combined analysis with CEST and CPMG spectra selected](../assets/screens/exchange-experiments-light.png#only-light)
![Experiments step of a combined analysis with CEST and CPMG spectra selected](../assets/screens/exchange-experiments-dark.png#only-dark)

## How the parameters are shared

- CEST picks drive the per-residue starting values: `CS_A` from the A pick and `DW_AB` from the A–B distance.
- CPMG dispersion profiles carry no `CS_A` information, so **Seed CS_A from profiles** uses only CEST profiles.
- The residue table shows whichever profile a residue has: its CEST profile, otherwise its CPMG dispersion curve.
- When `DW_AB` would start at 0 ppm, resoFlow offers a quick fix of 2.0 ppm, as for CPMG.

## Method templates

- **2-state CEST + CPMG**: one joint least-squares fit of `PB`, `KEX_AB`, `DW_AB` and `CS_A`, with state-B relaxation tied to state A.
- **GRID → TRF refine (CEST + CPMG)**: a `PB` × `KEX_AB` grid, then a full fit.

!!! tip "Check each dataset alone first"
    Fit the CEST and CPMG data in separate analyses before combining them. If the two give very different `KEX_AB` or `PB`, a joint fit will report a compromise that describes neither dataset well. Investigate the difference first.
