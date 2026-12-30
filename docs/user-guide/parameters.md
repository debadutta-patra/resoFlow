# Parameters tab

The Parameters tab sets the starting values and bounds ChemEx uses, and writes them to the analysis's `parameters.toml`. Every value carries a badge that says where it came from.

For how to choose values, see [Choosing starting values and bounds](../concepts/starting-values-and-bounds.md). For the file format, see [Parameter TOML](../reference/parameter-toml.md).

## Layout

| Section | Contents |
| --- | --- |
| **Global starting values [GLOBAL]** | Values applied to every residue unless a residue has its own, such as `PB`, `KEX_AB` and `TAUC_A`. Derived kinetic quantities are shown beside them. |
| **Residue table** | One row per residue: `CS_A`, `CS_B`, `DW_AB`, optionally `R1_A` and `R2_A`, a profile thumbnail, the source badge and the method step that uses it |
| **Validation warnings** | Problems found in the current values, with quick fixes where possible |

The toolbar has **Import TOML** and **Inherit from run**.

![Parameters step with the global starting values, a validation warning and the residue table](../assets/screens/parameters-overview-light.png#only-light)
![Parameters step with the global starting values, a validation warning and the residue table](../assets/screens/parameters-overview-dark.png#only-dark)

## Values and bounds

A value can be a single starting value, or `[init, lower, upper]`. Explicit bounds replace ChemEx's default bounds, and they also set the support of the prior for MCMC. Choose **Bounds** next to a value to set them.

To remove a value so that ChemEx's default (or `[GLOBAL]`) applies, use the remove button on that value. Its badge changes to **ChemEx default**.

!!! note "Which value wins"
    resoFlow writes `[GLOBAL]` first, so a residue's own value overrides the global one. ChemEx applies the last matching entry in file order, so a hand-edited file with `[GLOBAL]` after a per-residue section would make the global value win everywhere.

## Source badges

| Badge | Meaning |
| --- | --- |
| **ChemEx default** | Not set in `parameters.toml`; ChemEx's default applies |
| **Picked** | From a CEST pick |
| **Peak position** | From the fitted peak position |
| **From profile** | Estimated from the deepest dip of the CEST profile |
| **Rex estimate** | Estimated from the CPMG dispersion amplitude |
| **Imported** | From an imported parameter file |
| **Inherited** | From a completed run |
| **Edited** | Changed by hand |
| **No B-Pick** | No minor-state pick, so `DW_AB` starts at 0 ppm |
| **Pick Moved** | The pick moved in Pick CEST after the last sync |
| **Excluded** | The residue is excluded from fitting |

## Editing many residues

Search the table, select rows (or **Select all visible residues**), then use **Bulk edit** to set one parameter for all of them. **R1_A/R2_A columns** shows or hides the relaxation columns.

## Re-syncing from picks

When CEST picks change after the last sync, a **Starting values out of date** banner appears. **Review Diff & Re-sync** lists each affected residue with its current value, current source and the new pick value. Choose which to sync; manual edits are left alone unless you select them.

## Importing a parameter file

**Import TOML** reads a ChemEx parameter file from an upload or pasted text. resoFlow keeps the bounds, shows lines it cannot represent, and converts obsolete temperature-coefficient parameters (`DWP`/`DWM`) with a preview of the conversion.

## Inheriting from a run

**Inherit from run** seeds starting values from an earlier completed run, in this analysis or another compatible one.

1. Choose the source run. If it was fitted at several temperatures or concentrations, choose which values to take under **Take the values at**.
2. Choose what to inherit: **Global Kinetics** (`kex_ab` and `pb`), `cs_a`, `dw_ab`, and **residue exclusions**.
3. For kinetics, optionally **Fix in run**: write `kex_ab` or `pb` as fixed in the method instead of fitting it.
4. Resolve any **chemical shift conflicts** between current and inherited values. **Fill Pick CEST tab** also writes the inherited shifts as picks.
5. **Apply Inherited Parameters**.

A run started this way shows **Seeded from `<source run>`** in its header, with a link to the source run.

## Estimating τc

The τc estimator gives a starting value for `TAUC_A` from molecular weight, temperature and optionally solvent viscosity relative to water. It uses τc(ns) ≈ MW(kDa)/2.6, scaled for viscosity and temperature. ChemEx keeps `TAUC_A` fixed by default and uses it only to seed relaxation estimates, so a rough value is enough.

## Writing values from the last run

The **Starting values** menu, in the bar above the pages, writes values from the last completed run into the next run's parameters file, with an old → new preview:

- **Write `<step>` fitted values → parameters**: every fitted value from that step.
- **Write `<step>` grid minimum → parameters**: the grid minimum of that step's grid axes. With several temperatures or concentrations, one value is written for each, such as `"KEX_AB, T->25.0C"`.
- **Continue from Run (restart.toml)**: creates a new analysis whose parameters file is the run's final state. The current analysis is unchanged.
