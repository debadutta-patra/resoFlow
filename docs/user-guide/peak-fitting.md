# Peak fitting

Peak fitting turns a pseudo-3D spectrum into per-residue intensities in every plane. Every relaxation and exchange analysis reads these intensities, so check the fits before you go further.

Open a spectrum from the project's **Spectra** tab. The bar across the top shows its four steps, how far each one is and which comes next:

| Step | What it is for |
| --- | --- |
| **General Information** | Files, experiment type and field. See [Describing a spectrum](projects-and-spectra.md#describing-a-spectrum). |
| **Spectra Viewer** | Load the peaks, set the fitting options and start the fit |
| **Logs** | Progress and output of the fit |
| **Peak Fitting Results** | Quality, values and plots of every peak. A fitted spectrum opens here. |

The row above it has the name of the spectrum, whether it is fitted, its file, and **Restore previous results** when an earlier fit was kept. Peaks you loaded or edited stay while you look at another step, but not when you leave the page: [save them](#loading-and-adjusting-peaks) first.

## Plot controls

| Control | Effect |
| --- | --- |
| **Base Level Threshold** | Lowest contour level. **Auto (8σ)** sets it from the spectrum's estimated noise. |
| **Multiplier** and **Contours** | Spacing and number of contour levels. |
| **Update Plot** | Redraws with the current settings. |

## Loading and adjusting peaks

1. Choose **Load Peaks**. resoFlow reads the peak list, or the JSON sidecar if you enabled **Use persistent peaktable**, and draws a marker on each peak.
2. Click a marker to select it, or use the box or lasso tool of the plot to select several. To move a peak, change its position in the **Loaded Peaks** table below the plot; a click on a row zooms to the peak.
3. **X Radius** and **Y Radius** (ppm) set the fitting window around a peak: for the selected peaks, or for all peaks when none is selected. **Apply to All Peaks** copies the current radius to every peak.
4. Choose **Save Peaks to JSON Sidecar** after editing. The sidecar sits next to the spectrum and keeps your positions and radii, independent of the original peak list.

![Spectra Viewer zoomed in on a selected peak, with its fitting window and the peak-fitting controls](../assets/screens/peak-fitting-viewer-light.png#only-light)
![Spectra Viewer zoomed in on a selected peak, with its fitting window and the peak-fitting controls](../assets/screens/peak-fitting-viewer-dark.png#only-dark)

## Fitting options

| Option | Choices |
| --- | --- |
| **Peaklist Format** | NMRPipe, Sparky, Analysis v2, Analysis v3, CSV |
| **Lineshape** | Pseudo-Voigt (default), Gaussian, Lorentzian, Voigt, PV × PV (an independent pseudo-Voigt along each axis) |
| **Algorithm** | **L-M** (Levenberg–Marquardt, default), **Trust** (Trust Region Reflective), **Powell**. See [Choosing an algorithm](#choosing-an-algorithm). |
| **Clustering** | **Auto** groups overlapping peaks for joint fitting, using a Disk, Square or Rectangle structuring element. **Mask** groups peaks whose fitting windows touch. With either, [neighbours are fitted together](#neighbouring-peaks). |
| **Advanced** | Manual noise level, maximum cluster size, parameters held fixed (fraction, sigma, centre), and the number of worker processes |

### Neighbouring peaks

Every point in the fitting window of a peak counts in the fit, so a signal in it that is not part of the model distorts the result. Peaks are therefore put in one cluster when the centre of one lies within 1.5 times the X and Y radius of the other, whatever clustering you chose. The reach is larger than the window because the flank of a peak just outside still extends into it.

This is checked again when a fit starts, with the radii in the peak table. A fit can thus have fewer clusters than the table shows, for example after you made the radii larger. **Fit Cluster** includes these neighbours too.

Large radii join more peaks. If a cluster becomes very large, make the radii smaller. A signal that is not in the peak list, or a residue you excluded, cannot be fitted with its neighbours; it shows up in their residuals.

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
| **Restore previous results** | In the row above the steps. Returns to the previous fit |

The buttons are below the options on the left. Follow the job on **Logs** or on the dashboard.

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

**Peak Fitting Results** shows one plane at a time. A summary strip gives the number of peaks, clusters and planes, the median quality factor, the median size of the residuals, the noise of the spectrum, the mean reduced χ², the lineshape and the algorithm.

### Choosing a plane

Move the **Plane** slider, or press ++left++ and ++right++. The slider also shows what the plane was recorded with: the CEST offset, the CPMG frequency or the relaxation delay. This needs a list on the spectrum with one entry per plane; otherwise only the plane number is shown. Plane 0 is the reference of a CEST or CPMG experiment.

### The table

The table has one row per peak. Height, amplitude and residual are those of the chosen plane. Press ++up++ and ++down++ to go through the peaks, or click a column title to sort.

**Q** is the quality factor of the peak: the typical size of data − fit divided by the typical size of the data, rms(data − fit) / rms(data), in the fitting window of the peak. 0 % is a perfect fit. It covers all planes together, because in a single plane it would come close to 100 % wherever a CEST dip leaves no signal.

Noise adds to Q, most of all for weak peaks. The value that **noise alone** would give is shown below the figure, and when you point at a Q in the table. A weak peak with a Q close to it is fitted as well as the data allow. A Q well above it means that the lineshape does not match, or that a neighbour in the window was not fitted. Sort by Q to find the peaks to look at first.

As a rule of thumb, for peaks well above the noise:

| Q | What it means |
| --- | --- |
| below about 7 % | Good |
| 7–15 % | Usually usable. The lineshape does not match exactly, or a little of another signal is in the window |
| 15–25 % | Look at the residuals before you use the peak |
| above 25 % | Do not trust the fit, unless noise alone gives a similar value |

These are not strict limits. For orientation, widths that are wrong by 10 % give a Q of about 10 %, and by 25 % about 20 %. Always compare Q with the value for noise alone.

Q compares the fit with the data only at the points of the spectrum. It cannot tell whether the height between them is right; see [Lost peaks](#lost-peaks).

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

A line narrower than a point can look like a good fit, with small residuals and a low Q. When a peak lies halfway between two points, such a line passes close to all of them but is far too high in between: its height can be twice the true one. Fit again; newer versions try a wider line too and keep the better result. The ratios between planes, and so a CEST or CPMG profile, change very little.

A lost peak keeps its position in the saved peak table, so the next fit can start from there. If an older version saved a lost position, load the peaks from the peaklist file again.

The check runs whenever results are opened, so it covers older fits too. A peak without a warning can still be fitted poorly: look at its residuals.

### Data and fit

Next to the table, the selected cluster is drawn in the chosen plane.

- **3D** shows the data as points and the fit as a mesh, whose lines connect the values of the fit at those points. The coloured surface is the residual, data − fit, on the same axis: it is flat at zero where the fit is good, rises and is red where the data lie above the fit, and falls and is blue where they lie below. The colours have a scale of their own, so that small residuals can be seen too. Click **Data** or **Fit** in the legend to hide it. Drag to rotate and scroll to zoom. The view stays as you set it when you change the plane.
- **Contours** shows the data, the model and the residuals as separate plots.
- **Same scale in all planes** keeps the height scale fixed, so that intensities can be compared between planes.

Data are teal and the fit is magenta in every plot of the results.

Below it, the height of the peak and the residual at its top are plotted over all planes. In a good fit the residuals scatter around zero. Click a point to go to that plane.

### Exporting

Both buttons are at the top of the results.

- **Export Peaks (CSV)** downloads the values of every peak in every plane, with the residual at the top of the peak. `q_all_planes` and `q_noise_only` are the quality factor of the peak and the one noise alone would give, as fractions. The `problem` column says why a peak counts as lost.
- **Report (PDF)** draws the data, the fit and the residuals of every cluster, in the plane where the cluster is strongest.

!!! note "Fits made with an older version"
    Older versions saved the χ² of the last plane for every plane. For such a fit the χ² is not shown; run the fit again to get it. Heights and amplitudes are not affected.

!!! note "Algorithm of older fits"
    Older versions always fitted with Levenberg–Marquardt, whatever algorithm was chosen, but showed the chosen one in the results. Run such a fit again to use the algorithm you chose.

![Peak fitting results: the peak table beside the 3D view of a cluster and its height over the planes](../assets/screens/peak-fitting-results-light.png#only-light)
![Peak fitting results: the peak table beside the 3D view of a cluster and its height over the planes](../assets/screens/peak-fitting-results-dark.png#only-dark)

!!! tip "Height or amplitude"
    Exchange analyses let you choose peak **Height** or fitted **Amplitude** (volume) as the intensity. Height is less sensitive to lineshape errors in crowded regions; amplitude uses more of the peak. Use the same choice for every spectrum in one analysis.
