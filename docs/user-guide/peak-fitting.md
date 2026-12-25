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
| **Algorithm** | **L-M** (Levenberg–Marquardt, default), **Trust** (Trust Region Reflective), **Powell**. See [Choosing an algorithm](#choosing-an-algorithm). |
| **Clustering** | **Auto** groups overlapping peaks for joint fitting, using a Disk, Square or Rectangle structuring element. **Mask** clusters strictly by contour connectivity. |
| **Advanced** | Manual noise level, maximum cluster size, parameters held fixed (fraction, sigma, centre), and the number of worker processes |

### Choosing an algorithm

The algorithm is used for the first fit of a cluster, which finds the shapes from all planes together, and for the fit of each plane. All three minimise the same χ², so they give nearly the same heights and amplitudes when they converge.

| Algorithm | When to use it |
| --- | --- |
| **L-M** | The normal choice. It is the fastest. |
| **Trust** | A check on L-M. It is about as fast and normally gives the same result. If a peak differs, keep the fit with the lower reduced χ². |
| **Powell** | When L-M stops at a poor fit. It does not use slopes and is several times slower. |

The errors of height and amplitude are calculated in the same way for every algorithm, from how strongly the model responds to each parameter. When the data do not determine all parameters, no error is given.

The Voigt lineshape has one width per axis: its Gaussian σ and Lorentzian γ are always equal. Use Pseudo-Voigt to fit the balance between Gaussian and Lorentzian.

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

**Peak Fitting Results** shows one plane at a time. A summary strip gives the number of peaks, clusters and planes, the median size of the residuals, the noise of the spectrum, the mean reduced χ², the lineshape and the algorithm.

### Choosing a plane

Move the **Plane** slider, or press ++left++ and ++right++. The slider also shows what the plane was recorded with: the CEST offset, the CPMG frequency or the relaxation delay. This needs a list on the spectrum with one entry per plane; otherwise only the plane number is shown. Plane 0 is the reference of a CEST or CPMG experiment.

### The table

The table has one row per peak. Height, amplitude and residual are those of the chosen plane. Press ++up++ and ++down++ to go through the peaks, or click a column title to sort.

A residual is data − fit, in the same units as the height. It is positive where the data lie above the fit.

- **Residual** is taken at the top of the peak. Compare it with the height, and with the **Noise** in the summary strip: residuals of up to about three times the noise are expected.
- **Largest residual** is the largest one anywhere in the fitting window of the peak, over all planes; click it to go to its plane. It also shows a wrong shape or a neighbour that was not fitted, which the residual at the top can miss.

Both columns are sorted by size, ignoring the sign. A strong peak has larger residuals than a weak one, because a small error in its shape counts for more. Above the figure, the largest residual of the cluster in the chosen plane is therefore given as a percentage of its strongest point.

### Lost peaks

A fit can end with a line that is no longer the peak you picked. A note above the results names these peaks; click one to go to the first plane it was lost in. In the table they have a warning sign. A peak counts as lost in a plane when the fitted line

- has its position outside the fitting window, the ellipse given by the X and Y radius,
- is narrower than one point of the spectrum, or
- is wider than the fitting window.

Do not use the height and amplitude of a lost peak. Analyses that use the fit still read them, so fit again with another lineshape or algorithm, or [exclude the residue](#excluding-residues) and fit again. A line that is only a little too wide can also mean that the radius is too small.

A lost peak keeps its position in the saved peak table, so the next fit can start from there. If an older version saved a lost position, load the peaks from the peaklist file again.

The check runs whenever results are opened, so it covers older fits too. A peak without a warning can still be fitted poorly: look at its residuals.

### Data and fit

Next to the table, the selected cluster is drawn in the chosen plane.

- **3D** shows the data as a solid mesh, the fit as a dashed mesh, and the residuals (data − fit) as the colour of the surface. Drag to rotate and scroll to zoom. The view stays as you set it when you change the plane.
- **Contours** shows the data, the model and the residuals as separate plots.
- **Same scale in all planes** keeps the height scale fixed, so that intensities can be compared between planes.

Below it, the height of the peak and the residual at its top are plotted over all planes. In a good fit the residuals scatter around zero. Click a point to go to that plane.

### Exporting

Both buttons are at the top of the results.

- **Export CSV** downloads the values of every peak in every plane, with the residual at the top of the peak. The `problem` column says why a peak counts as lost.
- **Export PDF report** draws the data, the fit and the residuals of every cluster, in the plane where the cluster is strongest.

!!! note "Fits made with an older version"
    Older versions saved the χ² of the last plane for every plane. For such a fit the χ² is not shown; run the fit again to get it. Heights and amplitudes are not affected.

!!! note "Algorithm of older fits"
    Older versions always fitted with Levenberg–Marquardt, whatever algorithm was chosen, but showed the chosen one in the results. Run such a fit again to use the algorithm you chose.

!!! example "Screenshot placeholder · `peak-fitting-results`"
    The results table beside the 3D view of a cluster, after a completed fit.
    Save as `assets/screens/peak-fitting-results-light.png` and `-dark.png`.

!!! tip "Height or amplitude"
    Exchange analyses let you choose peak **Height** or fitted **Amplitude** (volume) as the intensity. Height is less sensitive to lineshape errors in crowded regions; amplitude uses more of the peak. Use the same choice for every spectrum in one analysis.
