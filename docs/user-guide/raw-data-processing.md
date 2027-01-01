# Processing raw data

Turn a raw Bruker pseudo-3D experiment (relaxation, CPMG or CEST) into a spectrum of your project, without leaving resoFlow. You fill in values, [NMRPipe](https://www.ibbr.umd.edu/nmrpipe/) processes the data, and you check the result and correct its phase in the browser.

!!! note "Set up by an administrator"
    The **Process Raw Data** button appears once an administrator has installed NMRPipe for resoFlow. See [Raw spectrum processing](../administration/nmr-processing.md).

## Prerequisites

- The numbered experiment folder, which holds the file `ser`, the `acqus` files and the list of delays, counts or offsets. It must be in a directory the server can browse.
- One series of planes. Ordinary 3D experiments are not supported.
- A 2D works if several experiments were recorded in it, such as a hetNOE with its reference. See [Several experiments in one 2D](#several-experiments-in-one-2d).

## Starting a run

1. Open the project's **Spectra** tab and choose **Process Raw Data**. The list shows the project's earlier runs.
2. Choose **Process raw data**, then **Browse** to the experiment folder.
3. Change the name if you like, and choose **Start**.

resoFlow copies the files it needs into the project. The original folder is only read.

![A processed run in the Process step: the form of spex on the left, the spectrum with the phasing row on the right](../assets/screens/raw-data-processing-light.png#only-light)
![A processed run in the Process step: the form of spex on the left, the spectrum with the phasing row on the right](../assets/screens/raw-data-processing-dark.png#only-dark)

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

### Several experiments in one 2D

Some pulse programs record two or more experiments in turn and store them as one 2D: hetNOE and reference, in-phase and anti-phase, or a list of delays. The folder then has no `acqu3s`. resoFlow finds the experiments in the pulse program and makes one plane of each, in the order they were recorded. From there on, the data are treated like any other series.

The form shows what was found under **Experiments in this 2D**:

| Value | What to check |
| --- | --- |
| **Number of experiments** | How many were recorded together. |
| **Plane 1**, **Plane 2**, … | Their names. A hetNOE is named **NONOE** (the reference) and **NOE** (saturated) if the pulse program shows which comes first; others are **Exp1**, **Exp2** and so on. |
| **Order of the rows** | Which loop runs first. The line below shows the first rows as recorded; 1 and 2 are the two rows of one increment. |
| **Rows to split** | Rows of all experiments together. Smaller than planned if the experiment was stopped early. |

![Convert step of a hetNOE recorded as one 2D, with the two experiments found in the pulse program](../assets/screens/raw-data-split-light.png#only-light)
![Convert step of a hetNOE recorded as one 2D, with the two experiments found in the pulse program](../assets/screens/raw-data-split-dark.png#only-dark)

If the pulse program is not clear, resoFlow says why and does not split by itself. Compare the values with the pulse program, then tick **It holds several experiments**. When you [use the values for other experiments](#using-the-values-for-other-experiments), your answer applies to all data recorded with the same loops.

Data that TopSpin's `split` command has already separated are refused, because each part holds only one experiment. Choose the original experiment instead. Sums and differences of the experiments are not available.

Choose **Convert**. When it is done, the next step opens with the FIDs of the converted data. **Z** chooses the plane of the series, and **Mouse ▸ 1D Horizontal** shows the FID of one increment.

## 2. Process

This step is the window of [spex](https://github.com/debadutta-patra/spex), which looks and works like nmrDraw. Its processing form is on the left, the FIDs or the spectrum on the right. The form starts with common values: sine bell windows, a solvent filter, and the amide half of the direct dimension.

Choose **Execute Script**. When the job is done, the spectrum opens. Change the values and execute again as often as needed.

| In the window | What it does |
| --- | --- |
| **Execute Script** | Processes the data with the values on the left. |
| **FID** and **FT** | Switch between the converted data and the spectrum. |
| **X axis** and **Y axis** | Solvent filter, window, zero filling, phase, region and baseline correction of the direct and the indirect dimension. |
| **Linear Prediction** | Extends the indirect dimension before its Fourier transform. |
| Phasing row above the plot | Sliders and **Auto** for the phase, see below. **Proc ▸ Phasing row** hides and shows it. |
| **Proc ▸ Cancel job** | Stops the job, as **Cancel** at the top of the page does. |
| **Job log** | Shows what NMRPipe printed. |

The button at the top of the form folds it to make room for the spectrum. Values you typed stay when you look at another step, the log or the scripts. They are saved with the run when you choose **Execute Script**. Converting the data again starts the form anew.

The window makes its script from the form only. Editing scripts, macros and 1D trials are not available.

### Correcting the phase

1. Choose **Auto** in the phasing row above the spectrum. It finds **P0** of the direct dimension in the spectrum on the screen.
2. Switch the menu in the phasing row to **V-Axis** for the indirect dimension, and choose **Mouse ▸ 1D Vertical**. Click a peak and move **P0** until its slice looks right. Often it is 0°, 90°, -90° or 180°.
3. Choose **Execute Script**.
4. Switch back to **H-Axis** and choose **Auto** again. The result is better now that the indirect dimension is in phase, and only a few degrees should change. Execute once more.

#### Letting NMRPipe find the phase

The menu beside **Phase** under **X axis** also has **Auto**. With it, NMRPipe searches **P0** of the direct dimension every time the script runs, as in nmrDraw. Its settings appear in the form; empty fields keep the usual values.

- NMRPipe uses the phase of the indirect dimension for its search. If you change that phase much, execute again with **Auto**: the result can differ by a few degrees.
- After the run, the form shows the phase that was found. The run keeps it, and reports and archives name it.
- Other experiments that take over these values get a search of their own.

#### Setting the phase by hand

To set the direct dimension by hand, choose **Mouse ▸ 1D Horizontal**, click a peak and move the sliders. **P1** is rarely needed.

The sliders change **Phase** in the form at once, but only the slice on the screen. The spectrum changes when you execute. Afterwards the sliders are back at 0, because the new spectrum has the phase already.

!!! tip
    Negative peaks have the other colour. If every peak is negative, add 180° to **P0** of one dimension.

## 3. Add to project

Choose the experiment type and the list that belongs to the planes. The settings are the same as in [Describing a spectrum](projects-and-spectra.md#describing-a-spectrum), and can be completed there later.

If a frequency list is the only list that came with the data, **CEST** and the list are chosen for you. The ¹⁵N carrier is filled in from the spectrometer's own values (O/BF), the scale that `bf ppm` lists use. It can differ by some hundredths of a ppm from the centre of the spectrum, whose carrier is calculated from the water signal.

For a hetNOE split from one 2D, the experiment type and the order of the planes are filled in from the names of the planes.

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

1. Open the processed run and choose **Use for other experiments**. The list shows the pseudo-3D experiments beside the original folder, those with the same pulse program first. If the run was split from a 2D, other 2Ds with its pulse program are listed too. Add others with **Browse**.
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
| Every peak has a positive and a negative half | The phase is about 90° off. See [Correcting the phase](#correcting-the-phase). |
| All peaks are shifted by half the ¹⁵N width | **Rotate** under **Y axis** does not fit the data. resoFlow sets it from the recorded acquisition mode (`FnMODE`). Change it and process again. |
| All peaks are mirrored about the centre of the ¹⁵N axis | **Reverse** under **Y axis** does not fit the data. resoFlow sets it from TopSpin's `REVERSE` in `pdata/1`. Change it and process again. |
| Every peak appears twice | The acquisition mode of the indirect dimension is wrong. Convert again. |
| "This looks like a 2D of one experiment" | The folder holds a single 2D, or a part that TopSpin's `split` made. Choose the original experiment. |
| In a split 2D, every peak appears several times or at a wrong ¹⁵N shift | **Order of the rows** or **Number of experiments** does not fit the pulse program. Convert again. |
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
