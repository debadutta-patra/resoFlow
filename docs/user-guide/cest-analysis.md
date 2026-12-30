# CEST analysis

A CEST analysis fits CEST or D-CEST saturation profiles with ChemEx. Its distinctive page is **Pick CEST**, where you mark the major-state and minor-state dips of each residue; the picks become starting values.

For the science, see [CEST and D-CEST](../concepts/cest.md). For a guided first run, see the [CEST walkthrough](../get-started/cest-walkthrough.md).

## The workspace

The bar across the top lists the steps of the analysis in order. See [The step bar](running-fits.md#the-step-bar).

| Page | Purpose |
| --- | --- |
| **Experiments** | Choose spectra and the ChemEx module, and generate experiment files |
| **Pick CEST** | Review each residue's profile and pick the dips |
| **Parameters** | Starting values and bounds. See [Parameters tab](parameters.md) |
| **Methods** | Fitting steps, searches and statistics. See [Methods tab](methods.md) |
| **Logs** | Live log of the running or most recent fit |
| **Results** | Fitted values, diagnostics, report and archive. See [Results and statistics](results-and-statistics.md) |

## Experiments

1. **Select CEST spectra**, one per B1 field. Each needs fitted peaks, an F3 offset list, B1 and a saturation time.
2. **Choose the ChemEx module**: 9 CEST and D-CEST modules are available, such as `cest_15n` (pure in-phase 15N CEST) and `dcest_15n`. See [Experiments](../experiments/index.md).
3. **Choose the kinetic model** (`2st` by default) and the **Intensity** (**Height** or **Amplitude**).
4. **Generate** the experiment files and preview them. The **B₁ Fields & Colors** legend sets the colour used for each field in every plot.
5. **Inherit R1 or R2** (optional). **Inherit R1 from Analysis** and **Inherit R2 from Analysis** take per-residue rates from a completed relaxation analysis as starting values. **None (ChemEx default)** leaves the starting value to ChemEx.
    - The rates are written to **Parameters** as `R1_A` or `R2_A`. The method is not changed: whether they are then fitted or held fixed is set on **Methods**.
    - Residues are matched by number, amino acid and nucleus. Residues without a rate start from ChemEx's default and are listed. Residues excluded in the relaxation analysis are left out.
    - Relaxation rates depend on the field. resoFlow says so when the rates were measured at another field than the CEST data.

![CEST Experiments step with two B1 spectra selected and the generated experiment files](../assets/screens/cest-experiments-light.png#only-light)
![CEST Experiments step with two B1 spectra selected and the generated experiment files](../assets/screens/cest-experiments-dark.png#only-dark)

## Pick CEST

Pick CEST shows each residue's profile, I/I0 against offset, for every B1 field. Offsets are stored in Hz from the carrier and shown in ppm.

### Picking dips

- The major-state (**A**) position starts at the fitted peak position, drawn as a dotted line. Drag it, or click to re-pick, then press **Accept** to confirm.
- To pick a minor state, arm it and click the dip. Click the pick-mode control to cycle states, or press ++a++ to ++f++ to arm a state directly. Most analyses use **A** and **B**.
- A click places the pick exactly where you click. ++alt++ and click snaps it to the nearest dip minimum instead.
- Drag over the profile to zoom in for a precise pick. The zoom stays while you pick; double-click to see the whole profile again.
- Press ++n++ when no excited state is visible.
- Use **Include Residue** to exclude or include a residue.

### Finding weak minor dips

| Tool | What it shows |
| --- | --- |
| **Difference trace** | Lowest B1 minus highest B1, interpolated onto a common offset grid. A minor dip that is broadened away at high B1 stands out. |
| **Overview heatmap** | Raw I/I0 for all residues, with the colour range fitted to each panel |
| **One-state fit** | A fit of each profile without exchange. Residues whose fitted R2 is a high outlier (above median + 3 × 1.4826 × MAD by default) are flagged, because a one-state fit that cannot place a minor dip broadens the main dip instead. |

**Re-run the one-state fit** repeats it for all residues using the current masks.

![Pick CEST for one residue: profiles at two B1 fields, the A and B picks, the difference trace and the residue list](../assets/screens/cest-pick-light.png#only-light)
![Pick CEST for one residue: profiles at two B1 fields, the A and B picks, the difference trace and the residue list](../assets/screens/cest-pick-dark.png#only-dark)

### Masking planes and offsets

Use the profile filter controls to leave out planes or offset ranges:

- **Exclude planes** by index, for example a plane affected by an artefact.
- **Exclude offset ranges** by centre offset and bandwidth in Hz. By default the range at the resonance, one B1 wide, is left out. Remove every range to use all points, or press **Reset** to bring the default back.

ChemEx filters points per experiment, not per residue, so a mask removes that plane for every residue of that B1 experiment. Masks change only the generated experiment file (`filter_planes`); raw data files are never modified.

### Statuses, notes and export

Each residue is unreviewed, accepted (picked), no excited state, or excluded. Notes and flags are saved with the analysis and copied into the report. The export button downloads picks, statuses, masks and notes as CSV or TOML.

## From picks to starting values

When parameters are synced, the A pick sets `CS_A` and the distance from A to B sets `DW_AB`. On the [Parameters tab](parameters.md):

- Residues without a B pick show **No B-Pick** and start with `DW_AB` = 0 ppm.
- If you move picks after syncing, a **Starting values out of date** banner appears. **Review Diff & Re-sync** shows the old and new values and lets you choose which to update.
- **Seed CS_A from profiles** estimates `CS_A` from the deepest dip for residues that have neither a pick nor a value of their own.

## Parameters, Methods and running

The rest of the workflow is shared with CPMG and combined exchange analyses. Good starting templates are **2-state CEST**, **GRID → TRF refine (CEST)** and, for three-state systems, **3-state CEST**. See [Methods tab](methods.md).

The scientific checks include two specific to CEST: a note when `PB` or `KEX_AB` are fitted globally from a single B1 field, and a suggestion to tie `R2_B` to `R2_A` when it is fitted per residue.
