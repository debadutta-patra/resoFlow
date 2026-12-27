# Choosing starting values and bounds

A least-squares fit only improves the guess it starts from. Exchange fits have several local minima and strongly correlated parameters, so the starting values and bounds often decide which answer you get. This page gives practical defaults and the reasons behind them.

The values are set on the [Parameters tab](../user-guide/parameters.md); fixing and constraining happen on the [Methods tab](../user-guide/methods.md).

## Fit, fix or constrain

| Parameter | Usual treatment | Why |
| --- | --- | --- |
| `PB`, `KEX_AB` | Fit, globally across residues that report the same process | They describe the process, not the residue |
| `DW_AB` | Fit per residue | Each residue has its own shift difference |
| `CS_A` | Fit per residue (CEST); fixed for CPMG | CEST profiles determine it; CPMG data do not |
| `R2_A` | Fit per residue (CPMG); often fixed or fitted (CEST) | It sets the dispersion baseline in CPMG |
| `R2_B` | Constrain to `R2_A`, or one global value | Rarely determined residue by residue |
| `R1_A`, `R1_B` | Fixed from a relaxation analysis, or fitted when reference planes exist; `R1_B` tied to `R1_A` | Poorly determined by exchange data alone |
| `TAUC_A` | Fixed | ChemEx uses it only to seed relaxation estimates |

## Starting values

| Parameter | Good starting point | Where resoFlow gets it |
| --- | --- | --- |
| `CS_A` | The major-state peak position | Fitted peak position, CEST A pick, or the deepest dip of the profile |
| `DW_AB` (CEST) | The distance from the A dip to the B dip | CEST B pick; 0 ppm when no B pick (marked **No B-Pick**) |
| `DW_AB` (CPMG) | About 1–3 ppm for 15N, never exactly 0 | Rex estimate, or the 2.0 ppm quick fix |
| `PB` | 0.02–0.05 | ChemEx default 0.05 |
| `KEX_AB` | 50–200 s⁻¹ for CEST; 500–2000 s⁻¹ for CPMG | ChemEx default 200 |
| `R2_A` | The plateau of the dispersion curve, or a value from an R2 analysis | [Inherit R2 from Analysis](../user-guide/cest-analysis.md#experiments) (CEST) |
| `R1_A` | A value from an R1 analysis | [Inherit R1 from Analysis](../user-guide/cest-analysis.md#experiments) (CEST) |
| `TAUC_A` | MW(kDa)/2.6 ns at 300 K in water | The τc estimator |

!!! warning "Never start CPMG Δϖ at zero"
    The dispersion depends on Δω². At exactly 0 its gradient with respect to Δϖ is zero, so the fit has no direction to move in and can stay at 0. resoFlow warns about this and offers 2.0 ppm, the value ChemEx's own CPMG examples use.

## Bounds

A bound does two things: it stops the fit from wandering into unphysical regions, and it sets the support of the prior for MCMC.

- **`PB`**: an upper bound of 0.5 keeps B as the minor state. ChemEx's default upper bound is 1.
- **`KEX_AB`**: keep the bounds wide (ChemEx: 0 to 10⁶ s⁻¹) unless you have a reason, and narrow the search with a grid instead.
- **`DW_AB`**: ±15 ppm covers almost all 15N cases; resoFlow warns about |Δϖ| above a module-specific threshold (15 ppm for 15N CEST).
- **Relaxation rates**: must stay positive.

A parameter that finishes **at bound** (its 95% interval reaches the bound) is determined by the bound, not the data. Do not report it as a fitted value; widen the bound or simplify the model.

## Use a search instead of guessing

When you do not know kex and pB, scan them:

- A **grid** over `PB` × `KEX_AB` on a log scale, with the other parameters fitted at each point, then a full fit from the minimum. The **GRID → TRF refine** templates do this.
- **Differential evolution** over the same parameters, then a full fit. The **DE seeding → TRF** template does this.

If the grid minimum sits on the edge of the grid, extend the range and run again.

## Seeding from earlier work

- **Inherit from run** copies kinetics, shifts and exclusions from a completed run, for example a CEST fit used to seed a combined fit.
- **Write fitted values → parameters** copies the last run's results into the next run's starting values.
- **Continue from Run (restart.toml)** starts a new analysis from a run's final state.
