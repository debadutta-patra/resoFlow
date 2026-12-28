# Processing raw data

Turn a raw Bruker pseudo-3D experiment (relaxation, CPMG or CEST) into a spectrum of your project, without leaving resoFlow. You fill in values, [NMRPipe](https://www.ibbr.umd.edu/nmrpipe/) processes the data, and you check the result and correct its phase in the browser.

!!! note "Experimental"
    The feature is off by default. The **Process Raw Data** button appears once an administrator has turned it on. See [Raw spectrum processing](../administration/nmr-processing.md).

## Prerequisites

- The numbered experiment folder, which holds the file `ser`, the `acqus` files and the list of delays, counts or offsets. It must be in a directory the server can browse.
- One series of planes. Ordinary 3D experiments are not supported.

## Starting a run

1. Open the project's **Spectra** tab and choose **Process Raw Data**. The list shows the project's earlier runs.
2. Choose **Process raw data**, then **Browse** to the experiment folder.
3. Change the name if you like, and choose **Start**.

resoFlow copies the files it needs into the project. The original folder is only read.

!!! example "Screenshot placeholder · `raw-data-processing`"
    A processed run: the **2. Process** values on the left, the spectrum with the phasing row open on the right.
    Save as `assets/screens/raw-data-processing-light.png` and `-dark.png`.

## 1. Convert

The form is filled in from the parameter files. Check these values first:

| Value | What to check |
| --- | --- |
| **Carrier positions** | Calculated from the water signal at the sample temperature recorded with the data. If that temperature was wrong, enter the right one. Choose **O1/BF1** to use the spectrometer's own values, for example to match older spectra. |
| **The series of planes is** | **Inner loop** if every plane was recorded for one increment before the next increment started. |
| **Planes** | The number recorded. It is smaller than planned if the experiment was stopped early. |
| **Acquisition mode** of the indirect dimension | Must match the pulse program, for example Echo-AntiEcho or States-TPPI. |

Changing the source or the temperature replaces the carrier positions below it, so do that before you edit them.

If the experiment came with a list (`vdlist`, `vclist` or `fq1list` to `fq8list`), the form names it. The planes are only numbered here; you choose their list in [step 3](#3-add-to-project).

Choose **Convert**. When it is done, the next step opens and **FIDs** shows the converted data. **Z** chooses the plane of the series, and **Mouse ▸ 1D Horizontal** shows the FID of one increment. The FIDs stay available until you add the spectrum to the project.

## 2. Process

The form starts with common values: sine bell windows, a solvent filter, and the amide half of the direct dimension. Choose **Process**; the spectrum appears on the right.

Windows, zero filling, linear prediction, the region and baseline correction are set per dimension. Less common options are under **More for X** and **More for Y**.

### Correcting the phase

Choose **Phase automatically**. resoFlow searches **P0** of both dimensions in the spectrum, enters the values and processes the data again. **P1** stays as it is, which is 0 unless you changed it. The search uses the plane with the highest peak and expects most of its peaks to be positive. Look at the result: a few degrees may be left to correct, more if the spectrum has only a few peaks. Choosing **Phase automatically** again refines it, because the baseline correction works better on a spectrum that is nearly in phase.

To set the phase by hand:

1. In the viewer choose **Proc ▸ Phasing row**.
2. Choose **Mouse ▸ 1D Horizontal** for the direct dimension or **1D Vertical** for the indirect one, and click a peak to see its slice.
3. Move the **P0** and **P1** sliders until the slice looks right. For the direct dimension, **Auto** gives a starting point.
4. Below the viewer, choose **Use for X** or **Use for Y**. The complete phase goes into the form.
5. Choose **Process again**.

The sliders change only the slice. The spectrum changes when it is processed again, and you can repeat this as often as needed. In [spex's window](#processing-in-spex) you can skip step 4: the sliders fill in the form there.

!!! tip
    Negative peaks have the other colour. If every peak is negative, add 180° to **P0** of one dimension.

### Processing in spex

If you know nmrDraw, choose **Process in spex** above the result. It opens the window of [spex](https://github.com/debadutta-patra/spex) with its processing form, the FIDs or the spectrum, and the phasing row side by side. It starts with the values of the form in step 2.

| In the window | What it does |
| --- | --- |
| **Execute Script** | Processes the data with the values on the left. When the job is done, the spectrum opens. |
| **FID** and **FT** | Switch between the converted data and the spectrum. |
| **Proc ▸ Phasing row** | Its sliders change **Phase** in the form at once, so you only choose **Execute Script** again. They go back to 0 after each run, because the new spectrum has the phase already. |
| **Proc ▸ Cancel job** | Stops the job, as **Cancel** at the top of the page does. |
| **Job log** | Shows what NMRPipe printed. |

Both ways run the same jobs, and each run is recorded with its values. After **Execute Script** the form in step 2 has the values too. Choose **2. Process** to go back to it, for example for **Phase automatically**. Values you typed in spex but did not execute are lost when you leave the window; a look at **Log** or **Scripts** keeps them.

The window makes its script from the form only. Editing scripts, macros, 1D trials and automatic phasing with NMRPipe are not available.

## 3. Add to project

Choose the experiment type and the list that belongs to the planes. The settings are the same as in [Describing a spectrum](projects-and-spectra.md#describing-a-spectrum), and can be completed there later.

If a frequency list is the only list that came with the data, **CEST** and the list are chosen for you. The ¹⁵N carrier is filled in from the spectrometer's own values (O/BF), the scale that `bf ppm` lists use. It can differ by some hundredths of a ppm from the centre of the spectrum, whose carrier is calculated from the water signal.

A CEST list may have fewer offsets than there are planes. resoFlow then treats the extra planes at the start as reference planes and asks you to confirm it. A list that cannot belong to the planes is not offered, and the page says why.

Choose **Add spectrum to project**. The spectrum opens, ready for [peak fitting](peak-fitting.md). The copy of the raw data is removed; the run keeps its values, scripts and log. To change the processing later, see [Processing again](#processing-again).

## Processing again

You can change the phase, the windows or any other value after the spectrum was added to the project:

1. Open the run. **Raw data processing** at the top of the spectrum's page leads to it.
2. Choose **Process again**. resoFlow copies the raw data from its original folder into a new run and processes it with the same values.
3. Correct the values as in steps 1 and 2 above, as often as needed.
4. In **Add to project**, choose what the spectrum is for:

| Choice | What happens |
| --- | --- |
| **Replace the one of …** | The spectrum in the project gets the new file. Its settings, lists, peak list and edited peaks stay. An existing peak fit is taken out, because it belongs to the old file: [fit the peaks](peak-fitting.md) again. |
| **Add another spectrum** | The old spectrum stays as it is. The form starts with its settings. Choose the peak list on the page of the new spectrum. |

A spectrum cannot be replaced while an analysis uses it or its peaks are being fitted, or if the number of planes has changed. The page then says why, and you can add the new one beside it. This keeps the reports of finished analyses true: they describe how their spectra were processed.

After a replacement the old run is marked **No longer in the project**. It still holds the old spectrum. Delete it when you no longer need it.

!!! note
    The original folder of the raw data must still be there.

## Using the values for other experiments

Experiments recorded in the same way usually need the same phases and windows. Process one, then hand its values on:

1. Open the processed run and choose **Use for other experiments**. The list shows the pseudo-3D experiments beside the original folder, those with the same pulse program first. Add others with **Browse**.
2. Tick the experiments.
3. Leave **Convert and process right away** on to process them all, or turn it off to check the values of each run yourself.
4. Choose **Start**, and leave the dialog open until every experiment has been copied. The jobs then run in the background; the list of runs shows how far they are.
5. Open each run, look at its spectrum, correct the phase if needed, and add it to the project.

To do this for a single experiment, choose the run under **Values** when you start a new one.

| Taken from the other run | Read from the new data |
| --- | --- |
| Source of the carrier positions and the temperature you entered | Number of points and planes |
| Everything you changed by hand in **Convert** | Every other value in **Convert** |
| All values in **Process**, with the phases | |

!!! warning
    If you entered a temperature by hand, it applies to the other experiments too. For experiments recorded at another temperature, start from a run that uses the recorded one.

An experiment is refused if its two dimensions were recorded with other nuclei. If the values do not work for an experiment, for example because it was stopped early, its run waits as **Values need a check** and says why.

## Log and scripts

**Log** shows what NMRPipe printed. **Scripts** shows the two NMRPipe scripts made from your values. They can be read but not edited: change the values instead.

**Cancel** stops a running job. After a cancelled or failed job, correct the values and start the step again.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| No **Process Raw Data** button | The feature is off. Ask your administrator. |
| Every peak has a positive and a negative half | The phase is about 90° off. Choose **Phase automatically**, or see [Correcting the phase](#correcting-the-phase). |
| All peaks are shifted by half the ¹⁵N width | **Swap the halves** under **More for Y** does not fit the data. resoFlow sets it from the recorded acquisition mode (`FnMODE`). Change it and process again. |
| All peaks are mirrored about the centre of the ¹⁵N axis | **Reverse the spectrum** under **More for Y** does not fit the data. resoFlow sets it from TopSpin's `REVERSE` in `pdata/1`. Change it and process again. |
| Every peak appears twice | The acquisition mode of the indirect dimension is wrong. Convert again. |
| "There are no clear peaks to find the phases with" | Set the phase by hand, or check the conversion values as in the next row. |
| "No plane has a clear peak" | Check the order of the loops, the acquisition mode and the carriers, then convert again. |
| "These sizes describe … bytes, but ser has only …" | The experiment was stopped early. Reduce **Planes**, or the points of the indirect dimension if the series is the inner loop. |
| "Planes without any signal or noise" | As above: these planes were not recorded. |
| "The experiment folder was not found" after **Process again** | The raw data was moved or its disk is not connected. Put it back, or start a new run from its new place and choose the old run under **Values**. |
| "The container with NMRPipe did not start" | Ask your administrator to build its image. |

Reports of analyses that use these spectra list how each was processed, and the reproducible archive holds the values and scripts. See [Reports and export](reports-and-export.md).

If you publish spectra processed this way, cite NMRPipe: F. Delaglio, S. Grzesiek, G. W. Vuister, G. Zhu, J. Pfeifer and A. Bax, *J. Biomol. NMR* **6**, 277–293 (1995).

## See also

- [Projects and spectra](projects-and-spectra.md)
- [Peak fitting](peak-fitting.md)
- [Project files](../reference/project-layout.md)
