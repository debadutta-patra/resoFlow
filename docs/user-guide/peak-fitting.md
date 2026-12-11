# Peak fitting

Peak fitting turns a pseudo-3D spectrum into per-residue intensities in every plane. Every relaxation and exchange analysis reads these intensities, so check the fits before you go further.

Open a spectrum from the project's **Spectra** tab. Its pages are **General Information** (see [Describing a spectrum](projects-and-spectra.md#describing-a-spectrum)), **Spectra Viewer**, **Peak Fitting** and **Job Logs & Monitor**.

## Plot controls

| Control | Effect |
| --- | --- |
| **Base Level Threshold** | Lowest contour level. **Auto (8σ)** sets it from the spectrum's estimated noise. |
| **Multiplier** and **Contours** | Spacing and number of contour levels. |
| **Update Plot** | Redraws with the current settings. |

## Loading and adjusting peaks

1. Choose **Load Peaks**. resoFlow reads the peak list, or the JSON sidecar if you enabled **Use persistent peaktable**, and draws a marker on each peak.
2. Click a marker to select it; shift-click to select several. Drag a marker to move it.
3. **X Radius** and **Y Radius** (ppm) set the fitting window around a peak: for the selected peaks, or for all peaks when none is selected. **Apply to All Peaks** copies the current radius to every peak.
4. Choose **Save Peaks to JSON Sidecar** after editing. The sidecar sits next to the spectrum and keeps your positions and radii, independent of the original peak list.

!!! example "Screenshot placeholder · `peak-fitting-viewer`"
    The contour plot with peak markers, one cluster selected and its fitting window shown, and the peak-fitting controls beside it.
    Save as `assets/screens/peak-fitting-viewer-light.png` and `-dark.png`.

## Fitting options

| Option | Choices |
| --- | --- |
| **Peaklist Format** | NMRPipe, Sparky, Analysis v2, Analysis v3, CSV |
| **Lineshape** | Pseudo-Voigt (default), Gaussian, Lorentzian, Voigt, PV × PV (an independent pseudo-Voigt along each axis) |
| **Algorithm** | Levenberg–Marquardt (default), Trust Region Reflective, Nelder–Mead, Powell |
| **Clustering** | **Auto** groups overlapping peaks for joint fitting, using a Disk, Square or Rectangle structuring element. **Mask** clusters strictly by contour connectivity. |
| **Advanced** | Manual noise level, maximum cluster size, parameters held fixed (fraction, sigma, centre), and the number of worker processes |

## Running a fit

| Action | Effect |
| --- | --- |
| **Re-cluster** | Recomputes clusters from the current peak positions without fitting |
| **Fit All Clusters** (or **Rerun Fitting**) | Fits every cluster in every plane as a background job |
| **Fit Cluster `<id>`** | Appears when one peak is selected; refits only that cluster, which is much faster when you are working on one region |
| **Restore Backup Fitting** | Returns to the previous fit |

Follow the job on **Job Logs & Monitor** or on the dashboard.

## Correcting referencing

Peaklists are referenced independently of the spectrum, so the shifts they hold are often a few hundredths of a ppm away from where the peak actually sits. Rather than edit every row, set a **referencing offset** for each axis. Offsets may be negative: a −0.02 ppm X offset moves every X position down by 0.02 ppm.

**Referencing Offsets** in the fitting panel takes an **X offset** and a **Y offset** in ppm. They are added to the peaklist's chemical shifts when the file is read; **Apply offsets & reload peaks** saves them on the spectrum and reloads the peaks at their corrected positions.

- The spectrum's own axis is not changed; only the peak positions, and with them the masks, clusters, fitted centres and reported shifts.
- An offset is applied once per load. The saved peaktable holds corrected positions, so loading it again does not shift it twice.
- Offsets are saved with the spectrum and travel with the analysis in `project.json`.

CCPN-style assignments are handled too: a row labelled `A.3.LYS.H` reads as residue 3, LYS, and spins named `138.83.E.H` (a spin-system label, not a residue number) are left unlabelled rather than guessed.

## Excluding residues

The **Loaded Peaks** table has a **Fit** checkbox on every row. Clearing it excludes that residue from the fit and from every analysis that inherits this spectrum's peak results: no amplitude, height or profile is written for it.

- Exclusion is saved on the spectrum, so it survives a reload and applies to the next fit without being set again.
- It matches by residue number: unchecking `23` also removes `23N` and `G23`; tell residues apart by their number, not their name.
- **Include all** next to the table clears the list.
- Peaks already fitted keep their rows in an existing results table until you refit; a relaxation or exchange analysis started before the refit still sees them.

## Reading the results

When fitting finishes, a summary strip shows the number of peaks, clusters and planes, the average χ² and reduced χ², the lineshape and the algorithm. Below it, a sortable table lists amplitude, position, FWHM, height and fit statistics, one row per peak per plane.

- **Export CSV** downloads the raw table.
- **Export PDF Report** creates a formatted report.

!!! example "Screenshot placeholder · `peak-fitting-results`"
    The results summary strip and the per-peak results table after a completed fit.
    Save as `assets/screens/peak-fitting-results-light.png` and `-dark.png`.

!!! tip "Height or amplitude"
    Exchange analyses let you choose peak **Height** or fitted **Amplitude** (volume) as the intensity. Height is less sensitive to lineshape errors in crowded regions; amplitude uses more of the peak. Use the same choice for every spectrum in one analysis.
