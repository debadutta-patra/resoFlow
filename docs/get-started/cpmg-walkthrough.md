# Walkthrough: first CPMG fit

This walkthrough takes your own CPMG relaxation dispersion spectra from import to a fitted two-state exchange model. It uses one analysis, a two-step method (a grid search, then a full fit), and the default settings wherever they are sensible.

For the reasoning behind each choice, see [CPMG relaxation dispersion](../concepts/cpmg.md) and [Fitting strategy](../concepts/fitting-strategy.md).

## What you need

| Item | Details |
| --- | --- |
| Spectra | One processed pseudo-3D spectrum per static field: NMRPipe `.ft2` or a Bruker `pdata` directory. Each plane is one CPMG frequency. Two fields are strongly recommended. |
| Plane list | A **VC list** with the number of CPMG cycles per plane (`0, 2, 4, 6, …`; `0` is the reference plane), or a **VD list** with frequencies in Hz or delays in s. |
| Constant-time delay | The CPMG relaxation delay `T_relax` in seconds, for example `0.04`. |
| Peak list | An assigned peak list in NMRPipe, Sparky, Analysis v2/v3 or CSV format. |
| Conditions | Sample temperature and the 15N carrier position (ppm). B0 is read from the spectrum where possible. |

!!! warning "Always attach the plane list"
    The plane list tells ChemEx which CPMG frequency each plane was recorded at. A wrong list produces a confident but wrong fit. Check the list against your pulse program before fitting.

## 1. Create a project

1. On the dashboard, choose **New Project**.
2. Give it a name and a **local directory path** on the server. Use the folder button to browse. resoFlow creates a subfolder there for the project's files.
3. Open the project. On **General Information**, paste the protein sequence and enter the molecular weight, then **Save Changes**. The sequence lets resoFlow label residues by type later.

## 2. Add and describe each spectrum

1. On the **Spectra** tab, choose **Add Spectrum** and pick the `.ft2` file or `pdata` directory for the first field.
2. Open the spectrum. On **General Information**, set:
    - **Experiment Type**: `CPMG`.
    - **VC List** (or **VD List**) and **T-Relax (s)**.
    - **Temperature (K)** and **Carrier (ppm)**. Check that **B0 (MHz)** was filled in from the file.
    - **Peaklist** path and format.
3. Save, then repeat for the spectrum at the second field.

![General Information of a CPMG spectrum with its VD list, T-Relax and B0 filled in](../assets/screens/walkthrough-cpmg-spectrum-metadata-light.png#only-light)
![General Information of a CPMG spectrum with its VD list, T-Relax and B0 filled in](../assets/screens/walkthrough-cpmg-spectrum-metadata-dark.png#only-dark)

## 3. Fit the peaks

1. Open the spectrum's **Spectra Viewer** step and choose **Load Peaks**.
2. Choose **Auto (8σ)** for the contour threshold, then **Update Plot**.
3. Check that each peak marker sits on its peak. Correct the position of any that do not in the **Loaded Peaks** table below the plot. Adjust **X Radius** and **Y Radius** so each fitting window covers its peak but not its neighbours.
4. Choose **Save Peaks to JSON Sidecar** so your edits survive, then **Fit All Clusters**.
5. When the job finishes, **Peak Fitting Results** opens. Sort the table by **Q** and look at the peaks with the highest values first. Repeat for the second spectrum.

See [Peak fitting](../user-guide/peak-fitting.md) for every option.

## 4. Create the CPMG analysis

1. In the project, open **Analysis** and choose **Add New Analysis**.
2. Name it and choose **CPMG**.
3. Open the analysis. The bar across the top lists the steps in order: **Experiments**, **Inspect Dispersion**, **Parameters**, **Methods**, **Logs** and **Results**.

## 5. Set up the experiments

On **Experiments**:

1. Select both CPMG spectra.
2. Choose the ChemEx module that matches your pulse sequence. For a standard 15N TROSY-based experiment that is `cpmg_15n_tr`; see [Experiments](../experiments/index.md) for all modules.
3. Leave **Kinetic Model** at `2st`.
4. Check **Constant-Time Delay**, **Carrier Position** and **Temperature** for each field.
5. Choose the **Uncertainty Error Mode**: **Duplicates** if you recorded repeated CPMG frequencies, otherwise **File** to use the peak-fitting errors.
6. Generate the experiment files and preview them.

![CPMG Experiments step with one spectrum selected, its settings and the generated experiment file](../assets/screens/cpmg-experiments-light.png#only-light)
![CPMG Experiments step with one spectrum selected, its settings and the generated experiment file](../assets/screens/cpmg-experiments-dark.png#only-dark)

!!! note "Record several B0 fields"
    The example shows one field, to keep it short. For a real study, record CPMG data at two or more static fields and fit them together. One field cannot separate pB from |Δω|, so its values can look precise and still be wrong. See [Why two fields help](../concepts/cpmg.md#why-two-fields-help).

## 6. Inspect the dispersion curves

On **Inspect Dispersion**, step through the residues with the arrow keys.

- A residue with exchange shows R2,eff falling as νCPMG rises. resoFlow reports **Rex**, the drop from the lowest to the highest frequency, with its error.
- Mark each residue **Accept** or **No exchange** (`N`). Use **Exclude** for residues with unusable data.
- For accepted residues, **Seed |Δω| from Rex** gives a starting chemical shift difference from the fast-exchange approximation.

See [CPMG analysis](../user-guide/cpmg-analysis.md#inspect-dispersion) for the screening statistics.

## 7. Check the starting values

On **Parameters**, check the global starting values for `PB` and `KEX_AB`. If resoFlow warns that `DW_AB` starts at 0 ppm, accept the quick fix: at exactly 0 the fit has no gradient to follow. See [Choosing starting values and bounds](../concepts/starting-values-and-bounds.md).

## 8. Build the method

1. On **Methods**, open **Templates** and choose **GRID → TRF refine (CPMG)**. This creates two steps: a grid over `PB` × `KEX_AB`, then a least-squares fit that releases both and reports covariance errors.
2. Use **Test on 1 residue** to check that the method runs before you commit to the full fit.
3. Open **Checks** to see scientific hints, such as too few data points per fitted parameter.

## 9. Run the fit

1. Set **Fit mode** to **Global** so all accepted residues share one `PB` and `KEX_AB`.
2. Choose **Run ChemEx**. Follow progress on **Logs**. **Stop Run** cancels the job.

## 10. Read the results

On **Results**:

- Pick the last step with the **Step** selector.
- Check each residue's fitted curve and reduced χ². Values well above 1 mean the model or the errors do not describe the data.
- Read the global `KEX_AB` and `PB` and the derived rates and lifetimes in the kinetics cards.

![CPMG results: kinetics cards, residue table and the dispersion curve of one residue with its fit](../assets/screens/walkthrough-cpmg-results-light.png#only-light)
![CPMG results: kinetics cards, residue table and the dispersion curve of one residue with its fit](../assets/screens/walkthrough-cpmg-results-dark.png#only-dark)

## Next steps

- Add uncertainty estimates: in **Methods**, apply the **Final statistics step (MC + BS)** template, which appends a step that refits and runs Monte Carlo and bootstrap. See [Uncertainty](../concepts/uncertainty.md).
- Create a PDF report or a reproducible archive: [Reports and export](../user-guide/reports-and-export.md).
- Map per-residue `DW_AB` onto a protein structure: [Structure viewer](../user-guide/structure-viewer.md).
