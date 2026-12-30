# Walkthrough: first CEST fit

This walkthrough takes your own 15N CEST spectra from import to a fitted two-state exchange model. Its main extra step compared with CPMG is **Pick CEST**, where you mark the major and minor dips of each residue's profile.

For the reasoning behind each choice, see [CEST and D-CEST](../concepts/cest.md).

## What you need

| Item | Details |
| --- | --- |
| Spectra | One processed pseudo-3D spectrum per B1 field: NMRPipe `.ft2` or a Bruker `pdata` directory. Each plane is one saturation offset. Two B1 fields are strongly recommended. |
| Offset list | An **F3 list** of saturation offsets in absolute ppm, one per plane in the order recorded. A first line such as `bf ppm` is skipped. Offsets more than 10 kHz below the carrier are treated as reference planes (no saturation). |
| B1 field | The nominal B1 strength in Hz for each spectrum, for example `13` and `26`. |
| Saturation time | `T_relax` in seconds, for example `0.4`. |
| Peak list | An assigned peak list in NMRPipe, Sparky, Analysis v2/v3 or CSV format. |
| Conditions | Temperature, carrier (ppm) and B0, which is read from the spectrum where possible. |

## 1. Create a project and add spectra

Follow steps 1–3 of the [CPMG walkthrough](cpmg-walkthrough.md), with these differences for each spectrum's **General Information**:

- **Experiment Type**: `CEST`.
- **F3 List**, **B1 (Hz)** and **T-Relax (s)**.

Fit the peaks of every spectrum before you continue.

## 2. Create the CEST analysis

1. In the project, open **Analysis**, choose **Add New Analysis**, name it and pick **CEST**.
2. Open it. The bar across the top lists the steps in order: **Experiments**, **Pick CEST**, **Parameters**, **Methods**, **Logs** and **Results**.

## 3. Set up the experiments

On **Experiments**:

1. Select the CEST spectra for every B1 field.
2. Choose the module. For pure in-phase 15N CEST that is `cest_15n`.
3. Leave **Kinetic Model** at `2st`, choose **Height** or **Amplitude** as the intensity, and generate the experiment files.

![CEST Experiments step with two B1 spectra selected and the generated experiment files](../assets/screens/cest-experiments-light.png#only-light)
![CEST Experiments step with two B1 spectra selected and the generated experiment files](../assets/screens/cest-experiments-dark.png#only-dark)

## 4. Pick the dips

**Pick CEST** shows each residue's profile, I/I0 against offset, for all B1 fields.

1. The major-state (A) position starts at the fitted peak position. Drag it or click to re-pick, then **Accept**.
2. If a minor dip is visible, arm state B and click it. The keys `A` to `F` arm a state directly. The pick lands where you click; hold `Alt` to snap it to the dip minimum.
3. If no minor dip is visible, press `N` (no excited state). Exclude residues with unusable profiles.
4. Use the **difference trace** (lowest B1 minus highest B1) to find weak minor dips.
5. Optionally run the **one-state fit**. It fits each profile without exchange. Residues whose fitted R2 is unusually high are flagged, because a hidden minor dip often shows up as a broadened main dip.

![Pick CEST for one residue: profiles at two B1 fields, the A and B picks and the difference trace](../assets/screens/cest-pick-light.png#only-light)
![Pick CEST for one residue: profiles at two B1 fields, the A and B picks and the difference trace](../assets/screens/cest-pick-dark.png#only-dark)

See [CEST analysis](../user-guide/cest-analysis.md#pick-cest) for every control.

## 5. Check the starting values

On **Parameters**, picks become starting values: `CS_A` from the A pick, and `DW_AB` from the distance between the A and B picks. Residues without a B pick start with `DW_AB` at 0 ppm and are marked **No B-Pick**. Check `PB` and `KEX_AB` in **Global starting values**.

## 6. Build the method and run

1. On **Methods**, choose the **2-state CEST** template: one least-squares fit of `PB`, `KEX_AB`, `DW_AB` and `CS_A`, with state-B relaxation tied to state A.
2. In **Methods**, select the residues to fit. **Test on 1 residue** checks the method quickly.
3. Set **Fit mode** to **Global**, then choose **Run ChemEx**.

## 7. Read the results

On **Results**, check each residue's fitted profile, reduced χ² and `DW_AB`, then the global kinetics cards. A CEST fit determines the sign of `DW_AB`, which the [Structure viewer](../user-guide/structure-viewer.md) can show.

![CEST results: kinetics cards, residue table and the fitted profiles of one residue at two B1 fields](../assets/screens/home-hero-light.png#only-light)
![CEST results: kinetics cards, residue table and the fitted profiles of one residue at two B1 fields](../assets/screens/home-hero-dark.png#only-dark)

## Next steps

- Seed a refit from this run: on another analysis's **Parameters** tab, use **Inherit from run**. See [Parameters tab](../user-guide/parameters.md#inheriting-from-a-run).
- Fit CEST and CPMG data together: [Combined exchange analysis](../user-guide/exchange-analysis.md).
- Add uncertainty estimates, then export: [Uncertainty](../concepts/uncertainty.md), [Reports and export](../user-guide/reports-and-export.md).
