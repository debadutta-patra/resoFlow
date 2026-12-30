# Methods tab

The Methods tab builds the ChemEx method: an ordered list of steps, each saying which residues to use, which parameters to fit, fix or constrain, and optionally a search and statistics. resoFlow writes it as a ChemEx v2 `method.toml`, shown live beside the editor.

For strategy, see [Fitting strategy](../concepts/fitting-strategy.md). For the file grammar, see [Method TOML](../reference/method-toml.md).

## Layout

| Area | Contents |
| --- | --- |
| **Step tabs** | One tab per step. Add, rename (double-click), duplicate, reorder by dragging, or remove steps. Each tab shows its fitted coordinate count and the last run's reduced χ². |
| **Pipeline** strip | The steps in order, with the search and statistics of each and a runtime estimate from the last run's timings |
| **Step sections** | Selection, roles, deterministic search and statistics for the active step |
| **Parameter table** | Every parameter's treatment in this step: fitted, fixed, constrained, derived, or set by the model |
| **method.toml** panel | The generated file, **Diff vs last run**, copy and download |

The toolbar has **Templates**, **Import TOML**, **Load from run…**, **Save as template**, **Checks**, **Test on 1 residue**, and undo/redo (++ctrl+z++ and ++ctrl+shift+z++).

![Methods step with a grid step and a refinement step, the pipeline and the generated method.toml](../assets/screens/methods-overview-light.png#only-light)
![Methods step with a grid step and a refinement step, the pipeline and the generated method.toml](../assets/screens/methods-overview-dark.png#only-dark)

## Steps

Each step is one ChemEx fit. Its name becomes the TOML section and the name of its output folder (for example `STEP1`). Fitted values always carry over: each step starts from the latest committed fit of the step before it.

## Selection

Choose the residues a step fits: **All**, **None**, **Invert**, a range such as `13-15, 25, 40-44`, or a saved named selection. Chips can be shaded by properties such as which residues have a CEST B pick.

Selection is step-local in ChemEx v2. A new step starts with all residues; use the copy action to take the previous step's selection once. An empty selection fits nothing and is flagged.

## Roles

Roles decide what each parameter does in the step:

| Role | Meaning |
| --- | --- |
| **FIT** | Varied by the fit |
| **FIX** | Held at its current value |
| **CONSTRAIN** | Set by an equation, for example `[R2_B] = [R2_A]` |

Roles are applied in order:

1. **Baseline model roles**: ChemEx's default treatment for these experiments and this kinetic model.
2. Choices from the parameter table.
3. **Ordered Roles (ROLES)**, top to bottom. Later entries win. Drag rules to change precedence.

### Selectors

A selector names a parameter, optionally narrowed by qualifiers:

| Example | Selects |
| --- | --- |
| `DW_AB` | `DW_AB` of every residue |
| `DW_AB, NUC->G24N-H` | `DW_AB` of residue G24 only |
| `R1_A, B0->800.13MHz` | `R1_A` at 800.13 MHz only |
| `R2_A, NUC->G23N, B0->800.13MHz, T->23C` | `R2_A` for one residue, field and temperature |
| `KEX_AB, [L]->1.0E-04M` | `KEX_AB` at one ligand concentration |

All qualifiers are listed in [Method TOML](../reference/method-toml.md#selectors-and-constraints).

Build selectors with the selector builder, or switch to raw text.

### Constraints

Type an equation with parameters in square brackets; typing `[` suggests names. For example `[R1_B] = 0.5 * [R1_A]`, or `[DW_AB, NUC->G31N-H] = [DW_AB, NUC->G24N-H]` to share one value between two residues.

### Taking roles from an earlier step

**ROLES_FROM** starts a step from another step's roles. The **GRID → TRF refine** templates use it so the refine step inherits the grid step's setup and then releases the grid parameters.

## Deterministic search

A step can run a search before its least-squares fit (SEARCH.GRID or SEARCH.DE):

| Search | How it works | Axis forms |
| --- | --- | --- |
| **Grid** | Profiles χ² over a grid of fixed values, fitting the other parameters at each point; the fit then starts from the minimum | `values(0.01, 0.02, 0.05)`, `lin(0, 10, 5)`, `log(100, 5000, 12)` |
| **Differential evolution (DE)** | A global stochastic search over ranges, seeded for reproducibility | `log(0.001, 0.2)`, `lin(-15, 15)` |

Each axis targets a fitted coordinate. **Reset to physical default range** restores a sensible range for that parameter. DE needs a `SEED`, an unsigned 64-bit integer; draw a new one with the dice button.

The runtime estimate in the pipeline strip uses the last run's time per fit multiplied by the number of grid points, so large grids show their cost before you run them.

## Statistics

A step can add uncertainty analyses after its fit:

| Statistic | What it does |
| --- | --- |
| **MC** | Monte Carlo: synthetic noise is added to the profiles, then each dataset is refitted |
| **BS** | Bootstrap: points are resampled with replacement within each profile, then refitted |
| **BSN** | Nucleus bootstrap: whole profiles are resampled, grouped by nucleus, then refitted |
| **MCMC** | Samples the posterior with an ensemble sampler; set the number of steps and the burn-in |

Each MC, BS and BSN replicate is one full refit of the step, so 100 replicates cost about 100 times the step's fit time. Set the number of parallel processes with **chemex fit --workers**. See [Uncertainty](../concepts/uncertainty.md).

## Templates

| Template | What it sets up |
| --- | --- |
| **2-state CEST** | One fit of `PB`, `KEX_AB`, `DW_AB` and `CS_A`; `R1_A` and `R2_A` fixed; state-B relaxation tied to A |
| **2-state CPMG** | One fit of `PB`, `KEX_AB`, `DW_AB` and `R2_A`, with `R2_B` tied to `R2_A` |
| **2-state CEST + CPMG** | One joint fit for combined analyses |
| **GRID → TRF refine** (CEST, CPMG, CEST + CPMG) | A `PB` × `KEX_AB` grid, then a step that releases both and reports covariance errors |
| **Two-step: global → local fits** | A global fit of `PB` and `KEX_AB` on well-behaved residues, then per-residue `DW_AB` fits with them fixed |
| **DE seeding → TRF** | Differential evolution over `PB` and `KEX_AB`, then a full fit |
| **3-state CEST** | One fit of `PB`, `PC`, `KEX_AB`, `KEX_AC` and the shifts, with B and C relaxation tied to A |
| **Tie state-B relaxation to A** | Adds `[R2_B] = [R2_A]` and `[R1_B] = [R1_A]` to the active step |
| **Final statistics step (MC + BS)** | Appends a step that refits and runs 100 MC and 100 bootstrap replicates |

**Save as template** stores the current method as a project or personal template, shown under **Your templates**.

## Importing and loading methods

- **Import TOML** reads a `method.toml` from a file or pasted text and previews it. Nothing changes until you confirm. Older v1 methods are migrated to v2, and the migration summary lists what changed and anything not imported.
- **Load from run…** replaces the current method with the one a completed run used. Undo restores the previous method.

## Testing before a full run

**Test on 1 residue** runs every step on one residue, without statistics and with at most 3 points per grid axis. It is never committed or shown as a result. Its timings feed the runtime estimates until a full run exists.

## Scientific checks

**Checks** lists soft hints. They are warnings or notes, never errors, and each can be switched off per project:

| Check | When it appears |
| --- | --- |
| Data points per fitted coordinate | An included residue has fewer than 10 data points per residue-local fitted parameter (threshold adjustable) |
| Global exchange from one B1 field (CEST) | `PB` or `KEX_AB` are fitted globally from a single B1 field |
| R2_B fitted per residue (CEST) | Suggests `[R2_B] = [R2_A]` or one global `R2_B` |
| Narrow KEX_AB search range (CEST) | Adds the CEST sensitivity window to grid and DE edge warnings |
| Strong correlations in the last run | Two fitted parameters had \|ρ\| > 0.9 |

resoFlow also warns when the last run's grid minimum sat on the first or last value of an axis: the true minimum may lie outside the range you scanned.
