# Changelog

## 2027.1.0 — 2027-01-01

### Upgrading from 2026.12.0

This release changes the database and the service units, so a rebuild and a restart are not enough. *Updating resoFlow* in the documentation describes each step.

1. **Back up first.** The backup script of 2026.12.0 saves only the database, so also copy `~/.config/resoflow/resoflow.env`. The first start updates the database, and 2026.12.0 cannot use it afterwards: to go back, restore the backup.
2. **Build the images, then run the installer again** with `-y`, `--skip-admin` and the port, data directory and network options of your install. It replaces the service units, adds a password for Redis and other missing security settings, and keeps your own.
3. If you pass `--public-url`, the installer now turns on multi-user mode, in which users see no files until they are granted a directory. Add `--single-user` to stay as you are.
4. Make offline bundles again; those of 2026.12.0 cannot be installed.
5. Ask users to reload open browser tabs.

Results and reports of earlier runs are corrected when an analysis is next opened, without a new fit. Files already downloaded are not: **download reports, archives and structure scripts again**, above all reports with a covariance-derived correlation matrix.

Some results are only corrected by a new run:

- Peak fits with the Voigt lineshape, for their linewidths and errors.
- Any peak fit whose χ², AIC or BIC you use.
- Peak fits with large residuals, a high Q, a peak far from its position, or lines marked as narrower than a point.
- Spectral density mapping whose R1 or R2 used the *Covariance* method.
- CPMG fits for which the data files were generated again and the page was left before the run: check their experiments.

The reasons are under *Fixed*.

### Added

- Change your own password from the key icon in the top bar. Other sessions are signed out.
- The audit log records sign-ins, failed sign-ins, password changes and changes to administrator rights.
- Directories can be mounted read-only: `--extra-browse-root PATH:ro`.
- Backups include the settings file, can go to another disk (`RESOFLOW_BACKUP_DIR`) and can include project files (`RESOFLOW_BACKUP_PROJECTS`).
- Peak fitting results show one row per peak for a chosen plane instead of one row per peak and plane. A slider, the arrow keys or a click on the intensity profile change the plane, which is labelled with its offset, CPMG frequency or delay.
- A 3D view of the data and the fit of each cluster, with the residuals as a surface on the same axis. The residuals (data − fit) of each peak are listed and plotted over the planes, and a quality factor says how well each peak is fitted.
- Peak fitting names the peaks a fit lost: those whose fitted line left its window, or became narrower than a point or wider than the window. Older fits are checked too.
- Structure viewer: *Minimum thickness* sets how thin the model may get, so residues without data stay visible. The PyMOL and ChimeraX exports use it too.
- Process raw Bruker pseudo-3D data into spectra with NMRPipe, in the window of spex, which works like nmrDraw: its processing form, the FIDs or the spectrum, phasing, Execute and Cancel in one place. The phase of the direct dimension can be found on the spectrum or by NMRPipe while it processes. The CEST list and its carrier are filled in from the recorded data. Data can be processed again later, and the result replaces the spectrum in the project or is added beside it. The values of one run can be applied to several other experiments at once. States-TPPI data, axes recorded in reverse and experiments stopped early are recognised. A 2D in which several experiments were recorded in turn, such as a hetNOE with its reference, is found from its pulse program and split into one plane for each. Reports and archives record how each spectrum was processed. `./deploy/install.sh --with-nmrpipe` turns it on and builds the image from the official download.

### Security

- Signing out did not reach the server, so a copied sign-in token kept working until it expired. Signing out now ends all your sessions, in other browsers too.
- In multi-user mode, a ChemEx configuration could name data files, output folders or experiment paths outside the project and so read or write another user's files. Every such path is now confined to the project, as are links inside run folders.
- Ten wrong passwords in five minutes block an account, whatever addresses they come from. Refusing an unknown email takes as long as refusing a wrong password.
- The login limit counted everyone behind an HTTPS proxy as one address. The proxy's client address is now used when the port is on loopback only.
- All containers drop their capabilities and cannot gain privileges. Postgres and Redis are pinned by digest everywhere.
- `--public-url` turns on multi-user mode. Re-running the installer adds security settings that older installs lack.
- Forms of the app cannot be sent to another site (`form-action` in the content security policy).
- Dependencies with known vulnerabilities are updated, and CI checks for new ones.

### Changed

- All analysis pages and the spectrum page with peak fitting share one layout: CEST, CPMG, combined exchange, R1, R2, hetNOE and spectral density mapping. The steps are in a bar across the top instead of a sidebar, which leaves more room for plots and tables. The bar shows how far each step is and which comes next, and the run button says why it is greyed out.
- Replaced the legacy `.webp` tab tiles and generic placeholder icons with a unified set of 17 theme-aware custom NMR SVG icons across the brand mark, project sidebar, sign-in/welcome screens, project spectra and analysis cards, the New Analysis picker, raw data processing, structure viewer, and every analysis step bar (giving distinct icons to **Pick CEST**, **Inspect Dispersion**, **Methods**, **Spectral Density**, **R1**, **R2**, **hetNOE**, and **Combined Exchange**).
- R1, R2 and hetNOE analyses: the results have a summary, a sortable table with rate and time constant, and a plot over the sequence where a click opens a residue. *Report (PDF)* now saves the server's report with the decay of every residue, instead of a separate PDF made in the browser.
- Peak fitting: loaded and edited peaks, and the chosen plane and peak of the results, stay while you look at another step. The fit buttons stay in view below the options. *Restore previous results* is above the steps. The log can be copied and downloaded. Data are teal and the fit is magenta.
- Spectral density mapping has a *Setup* and a *Results* step. The three densities are plotted above each other on one residue axis, and the chosen residue is marked in every plot.
- Every field has one colour in all plots of an analysis. The default colours differ from the blue and red of states A and B.
- Pick CEST: a click places the chemical shift exactly where you click, also between the points. Alt-click finds the nearest dip minimum and snaps to it; before, it was the other way round. The zoom stays while you pick, and a double-click only resets it.
- Pages that follow a run stop asking the server while their browser tab is hidden, and catch up as soon as it is shown again.
- The app follows the light or dark theme of the system, also when it changes, until you choose the other one. Choosing the system's theme again makes it follow once more.
- On narrow screens, the menu closes with Escape, and the Tab key stays inside it.
- Scrollbars are easier to see.
- The documentation shows the app in pictures, in the light and the dark theme. It now says that CEST offset lists are in ppm, not in Hz from the carrier, and that CPMG studies need data at several fields.
- Animations stop when the system asks for reduced motion. Spinners fade instead of turning.
- The app opens faster, above all on a slow connection. Signing in and the dashboard no longer wait for the plotting code, which is fetched with the first page that needs it, and the icons are a few kilobytes instead of several megabytes.
- The link of a page names its open step or tab, in every analysis, on the spectrum page, in the structure viewer, in administration and in raw data processing. Reloading keeps your place, and a copied link opens it.
- Browser tabs are named after the page: the project, spectrum, analysis or run.
- Password managers recognise the fields for signing in and registering. A *Skip to main content* link comes first when moving with the Tab key.
- Every dialog closes with Escape, except while something is being copied and when you must sign in again. The Tab key stays inside the dialog, and closing it returns you to the button that opened it. Dialogs that delete or replace results start on *Cancel*.
- CEST, CPMG and combined exchange: results of large fits appear sooner. After a fit, resoFlow read ChemEx's output again for the report and for each step, which took about a minute with a long MCMC run; it now reads it once, and several times faster. The results page downloads less than half as much, because the full covariance matrices stay in ChemEx's own files (`Statistics/Covariance` and `Statistics/Constrained`). Earlier results are made again when the analysis is next opened.
- The distributions of single parameters and of parameter pairs open at once, also after a long MCMC run. Each used to take seconds, because all samples were unpacked to show one parameter. resoFlow's copy of the samples (`mcmc_chains.npz`, `replicates.npz`) is no longer compressed for this, so it takes about 60% more space, as it does in ZIP exports. Files of earlier runs are converted when the analysis is next opened.
- Exporting an analysis as a ZIP takes seconds instead of most of a minute. It uses the PDF report that is prepared after each fit, and leaves out the same residues as the report. PDF reports of fits with several steps are also made faster.

### Fixed

- The server stopped answering, sign-in included, when about ten pages asked for running analyses at the same moment, and had to be restarted. The requests now share one question to the workers, wait for it only a few seconds, and leave the database free meanwhile. A run is also no longer marked as failed when the workers cannot be asked.
- Structure viewer: a step with resampling statistics in which a correlation has no value offered no metrics, because the server answered with an error.
- In the structure viewer, sidechains as sticks, probe spheres and residue labels were never drawn, and choosing another model of an NMR ensemble still showed the first one.
- Structure viewer: the PyMOL script drew every residue in the same grey and at the same width. It now shows the colours of the view, and a tube as wide as the magnitude of the value. Views that show the metric by colour only keep a uniform width.
- Structure viewer: with **|abs|**, the PyMOL and ChimeraX scripts drew negative values in the lowest colour. They now use the magnitude and keep the signed metric as well. The ChimeraX tube width follows the magnitude too; the most negative value was the thinnest.
- Structure viewer: on a logarithmic scale, the 3D view, the chart, the table, the sequence track and the scripts compared the plain value with a logarithmic range, so most residues got the highest colour. They now use the logarithm. The colour bars show the metric's own unit instead of log10 numbers, and a manual range with only one bound works.
- Structure viewer: the scripts round the colour range to six decimals instead of three, which shifted the colours of metrics with small values such as J(0.87ω_H).
- R1 and R2 analyses: the covariance errors were too small for spectra with large intensities, by about a quarter for R1 and half for R2 in our test data, and the error of I₀ was practically zero. Earlier runs are corrected when their results are read, from the data saved with them. Run spectral density mapping again if its R1 or R2 used the *Covariance* method. Errors from Monte Carlo, bootstrap and MCMC were not affected.
- R1, R2 and hetNOE analyses: the distribution of a parameter ended in an error for the covariance method, which has no samples. It now shows the normal distribution that the value and its error stand for, and so does the distribution of a pair. The correlation of rate and intensity was shown as 0 and is now calculated, also for earlier runs.
- The distribution of a parameter shows its standard deviation, which was missing. In the table of parameters, the errors of very large and very small values have their power of ten; an error of 5 × 10⁶ was shown as 0.05.
- The documentation inside the app: the sidebar ran over the links at the bottom of the page, and the switch between light and dark and the copy buttons of code blocks were missing. Equations were shown as LaTeX code; they are now drawn, also without a network.
- The installer did not notice a missing ChemEx image, so every fit failed later. It now builds it like the others.
- Analyses that were created in 2026.12.0 but never run looked as if they were waiting, and opening the dashboard marked them as failed. The update sets them to *Not Started*, also when an old project folder is imported.
- `--podman` with an archive and `--use-bundled-podman` stopped with an error, because a message ended up in the path of the program.
- The offline bundle held only one of its six images, under all six names, so resoFlow could not be installed from it. Bundles made before this need to be made again.
- The offline bundle contained other programs without their licences. The texts, and the source address of every package, are now in its `licenses/` folder. The web app has the licences of its packages in `/third-party-licenses.txt`.
- Image cleanup left every old version name on an image that a build had not changed, so `podman images` listed the same image dozens of times. Each image now keeps one version name besides `latest`.
- Reports: p<sub>B</sub> with errors from resampling, MCMC or a grid was printed with wrong errors, such as 0.4 +0.0/−0.4 % instead of 0.3562 +0.0026/−0.0023 %. Reports of earlier runs are corrected when the analysis is next opened.
- Reports marked nearly every k<sub>ex</sub> and p<sub>B</sub> as at its bound, because ChemEx's default range is so wide, and then listed the fitted globals of a step as *None (Fixed)*. A parameter is now at its bound only when its 95% interval reaches the bound.
- Reports left out residues without saying so. The detailed profiles showed only flagged residues, the table of degrees of freedom stopped after 24 residues, the parameter distributions after 24 parameters and the one-dimensional grid scans after four. All of them are now complete, so reports of large fits are longer.
- Reports warned that parameters without resampling statistics had errors from the covariance, but named none, and did so also when only values calculated from others, such as CS<sub>B</sub>, were concerned. The warning now lists the fitted parameters and residues, and appears only if there are any.
- PDF reports had blank pages and pages with only a heading before the grids of plots. The plots now start below their heading.
- Residuals beyond ±3.5σ were cut off in the PDF report and the exported plots. The axis now shows every point.
- CEST: the generated experiment files said *Offsets: 0*. They now show the number of offsets measured.
- CEST and CPMG: opening an analysis loaded its results file twice.
- Structure viewer: the R₁ᴬ, R₂ᴬ and R₂ᴮ rates of CEST, CPMG and combined exchange at each magnetic field were missing from the metrics, although the results hold them.
- Structure viewer: red-χ² of CEST, CPMG and combined exchange was offered as a metric but no residue had a value.
- Structure viewer: when an experiment file gives the sample temperature, the concentrations or D₂O, Δω, the chemical shifts, the rates, k<sub>ex</sub> and p<sub>B</sub> had no values. If a step has several temperatures or concentrations, each has its own entry in the list of metrics.
- CEST, CPMG and combined exchange: when an experiment file gives the sample temperature or concentrations, the results, the report and *Last committed* in *Methods* showed no k<sub>ex</sub>, p<sub>B</sub>, k<sub>AB</sub>, k<sub>BA</sub> or τ<sub>B</sub>. If a step has several temperatures or concentrations, *Methods* lists k<sub>ex</sub> and p<sub>B</sub> at each of them.
- Structure viewer: τ<sub>B</sub> is offered also for fits with a temperature or concentrations, at each of them.
- Structure viewer: for residue-specific models (`2st_rs`), k<sub>ex</sub>, p<sub>B</sub>, k<sub>AB</sub>, k<sub>BA</sub> and τ<sub>B</sub> showed the mean of all residues on each of them. Every residue now shows its own value.
- Inheriting parameters from a residue-specific fit with a protein or ligand concentration mixed its k<sub>ex</sub> and p<sub>B</sub> into another parameter.
- CEST, CPMG and combined exchange: a step with several temperatures or concentrations showed no k<sub>ex</sub>, p<sub>B</sub>, k<sub>AB</sub>, k<sub>BA</sub> or τ<sub>B</sub> in the results, the report and the archive. They are now shown for each of them, with their conditions.
- In such a step, a residue had the shifts and rates of the last temperature or concentration, and the report could give them the Monte Carlo or bootstrap errors of another one. Every value now has its own error and conditions, in the residue table, the plots, the step statistics, the report and the archive.
- Report: k<sub>ex</sub>, p<sub>B</sub> and other parameters scanned on a grid of ChemEx 2026.9 had no error, or another one than that of the grid. They now have the error of their own grid profile, at each temperature or concentration, and the report shows the profiles. A step that fits the parameter again after the grid keeps its own errors. If the grid does not enclose the interval, for example with the minimum at its edge, it gives no error.
- Report: with Monte Carlo or bootstrap samples at several static fields, R<sub>2</sub> had the errors of another field, and an R<sub>1</sub> without samples of its own those of R<sub>2</sub>.
- Inheriting parameters from a fit with several temperatures or concentrations took the values of the last one. You now choose the conditions. From a residue-specific fit (`2st_rs`), k<sub>ex</sub> and p<sub>B</sub> were those of the last residue; they are now the weighted mean of all residues.
- Residue-specific k<sub>ex</sub> and p<sub>B</sub> fitted with a protein or ligand concentration were stored as the values of another parameter, such as Δω. Earlier results are corrected when the analysis is next opened.
- The report of a fit with several steps could not be made if a step had error estimates from the covariance only, without Monte Carlo, bootstrap or MCMC samples. Such a step now shows the error distribution of each fitted parameter.
- A value at its bound of zero was printed with up to 20 digits, such as 0.0000000000000000024 +43.8181955145000188168, which pushed columns of the residue index off the page of the PDF report. The report now prints 0 +44/−0, and the results tables are as short.
- Reports and exports of CEST, CPMG and combined exchange listed a fitted parameter as *DERIVED* when ChemEx noted that a bound may make its error asymmetric, such as an R₂ᴮ of zero, or that a bound left it without an error. Earlier results are corrected when the analysis is next opened.
- Reports and archives listed a parameter that was stopped by a bound as *FITTED* if it depends on the static field, such as an R₂ᴮ of zero, or if the experiment file gives a temperature or concentrations. It is now *AT_BOUND*, and the residue has the flag *At Bound*. The archive also has the plot of a k<sub>ex</sub> or p<sub>B</sub> at its bound, which was left out. Reports of earlier runs are corrected when the analysis is next opened.
- Report: without Monte Carlo, bootstrap or MCMC samples, the matrix *Parameter Correlation Matrix (Covariance-Derived)* and the table of couplings below it did not come from the fit. **Earlier reports showed typical values for each kind of parameter**, such as −0.75 for k<sub>ex</sub> and p<sub>B</sub>; do not use them. Reports now show the correlations that ChemEx recorded, also for each step of a fit with several steps, with R<sub>2</sub> at every static field. Without recorded correlations (fits made before ChemEx 2026.9, and R1, R2 and hetNOE decay fits) there is no matrix. Reports of earlier runs are made again when next opened.
- Reports and archives: without Monte Carlo, bootstrap or MCMC samples, the errors of k<sub>AB</sub>, k<sub>BA</sub>, τ<sub>A</sub> and τ<sub>B</sub> ignored the correlation of k<sub>ex</sub> and p<sub>B</sub>. The error of k<sub>AB</sub> and τ<sub>A</sub> could be twice as large as that of ChemEx, and that of k<sub>BA</sub> and τ<sub>B</sub> slightly too small. They now use the correlation that ChemEx 2026.9 recorded. Fits made with older versions recorded none and keep their errors, labelled *INDEPENDENT_QUADRATURE*. Reports of earlier runs are corrected when the analysis is next opened.
- ZIP archives of fits with Monte Carlo, bootstrap or MCMC samples: the errors of k<sub>AB</sub>, k<sub>BA</sub>, τ<sub>A</sub> and τ<sub>B</sub> in `derived_kinetics.csv` and `fitted_parameters.json` ignored the correlation of k<sub>ex</sub> and p<sub>B</sub> and differed from those in the report. They now come from the samples, as in the report. Export the archive again to correct an earlier one.
- *Run Provenance & Execution Details* on the results page showed no date and no seeds, and the same command for every run. For fits made with ChemEx 2026.9 the version was wrong too. It now shows what ChemEx recorded, and says so when something was not recorded. Earlier results are corrected when the analysis is next opened.
- Reports and archives of fits made with ChemEx 2026.9 named the installed version of ChemEx, not the one that made the fit.
- The `README.txt` of ZIP archives named a wrong version of resoFlow and a command to check the files that could not work. The new command checks every file.
- *Methods*: the icon of the residue search sat below its box.
- CPMG results no longer warn about a single magnetic field while the setup is still loading.
- The |Δω| seeds of *Inspect Dispersion* use the p<sub>B</sub> and k<sub>ex</sub> of the setup also when the step opens before the setup has loaded; until now they could keep the default values.
- Spectral density mapping: the CSV and report links failed with an error about signing in.
- Structure viewer: every export asked for a metric although one was shown, until you had chosen it by hand. After a reload, the default metric was shown instead of the one you had chosen. *Reset view* and uploading a structure had the same effect on exports and saved views.
- Structure viewer: choosing an analysis showed its first step in the list but opened none. It now opens the primary step.
- Structure viewer: when the stored view could not be loaded, the default settings and an empty list of saved views were saved over it half a second later. Nothing is saved now until the view is loaded, and the page says so and offers *Load again*, which keeps what you have chosen in the meantime.
- R1 and R2 analyses: the delay axis of the decay plot said ms but showed seconds.
- R1, R2 and hetNOE analyses: residues excluded, spectra ticked and colours chosen since the page was opened were lost from view when a run started or ended.
- A finished analysis said *No fit results found* for a moment while its results were loading.
- Most plots showed no axis titles, and the decay plots in the relaxation PDF had none either. CEST plots now name the measured nucleus instead of always ¹⁵N.
- Pick CEST: the text of a switched-on button could not be read in the dark theme.
- The engine could report a fit cancelled while it was starting as crashed, failed or complete.
- In the light theme, the logs of peak fitting, relaxation and combined exchange and the JSON view of a report were dark text on a dark panel.
- In the dark theme, icons, warnings and links in about 30 parts of the app were too dark to read well.
- Opening the app in the dark theme showed a white page for a moment.
- The parameter table and the residue tables of CEST, CPMG and the structure viewer could be sorted only with the mouse. Screen readers now get the column names of every table.
- *Cancel*, *Select* and the file list of the file browser, and the qualifiers of a parameter in the methods editor, did not show that they had the keyboard focus.
- Enter, pressed to accept a word while typing Chinese, Japanese or Korean, also submitted the field.
- The analysis types in *Create New Analysis* could not be read in the dark theme.
- Shortcuts for residues and for undoing a method change no longer act on the page behind an open dialog.
- Copying a log, a TOML file, the report's JSON or a PyMOL script did nothing on installations opened over plain HTTP (`--lan`), and for `method.toml` the page said it had worked. It now works there too, and says so when it fails.
- After a long MCMC run, the whole app became slow, signing in and the dashboard included. All samples of the run were copied into its result files, which grew to gigabytes, and the dashboard read them on every visit. The samples now stay in their own files, and the dashboard reads only the few numbers it shows. The result files of existing runs are made again, much smaller, when the analysis is opened. `report.json` names the folder of the samples instead of containing them.
- *Stop Run*, and *Cancel* on the dashboard, did not end the fit. The page said *Cancelled*, but ChemEx went on in the background until it was done, in installations with Podman and in development setups. The worker, which started ChemEx, now ends it, and the page says *Cancelled* only once it has ended.
- When a stop failed, CEST and CPMG showed the run as failed although it went on. They now go on following it.
- Combined exchange: a run that was stopped while it waited in the queue started anyway.
- CEST, CPMG and combined exchange: a stopped or failed run took the place of the previous results when the next run started, so the last good fit was lost and *Restore previous results* brought back an empty run. The last good fit is now kept until another run has results.
- Combined exchange: the page went on showing a run as pending, running or cancelling after it had ended, until it was opened again.
- CPMG: *Restore previous results* appeared only after the page was opened again.
- CEST, CPMG and combined exchange: after *Restore previous results*, the page could still show the results of the newer run: in CEST until it was opened again, in the other two for up to a minute. *Config changed since last run* compared the settings with the newer run too, and the log of the restored run was lost. All of them now belong to the restored run. For a run that was replaced before this update, there is no record to compare with, so the notice stays away after it is restored.
- Combined exchange: *Restore previous results* deleted the newer run. It is now kept, so restoring again brings it back, as in CEST and CPMG.
- Peak fitting: when the log file of a fit was missing at the end, the results were lost. They are now saved.
- CEST, CPMG and combined exchange: after clearing all excluded residues, *Generate Experiment Files* still left out the residues excluded in the saved configuration, so they were missing from the fit. Combined exchange did the same with cleared picks. If you cleared all exclusions of an analysis, check that its residues are in the files, and generate again if not.
- Combined exchange: *Generate Experiment Files* put unsaved parameter changes back to the saved values, and replaced a parameter file edited as text by the values of the form. Both now stay as they are on the page.
- Combined exchange: *Generate Experiment Files* dropped the record of the last run, so an analysis opened again no longer showed *Config changed since last run* when it should.
- An interrupted save or a full disk could leave `project.json`, or the settings, peak table or peak fit of a spectrum, cut off or empty. These files now hold either the old or the new content, and a new peak fit replaces the previous one only once it is saved.
- CEST: *Inherit R1 from Analysis* and *Inherit R2 from Analysis* did nothing. The rates of the chosen analysis are now the starting values of `R1_A` and `R2_A`, residue by residue. The method decides whether they are fitted, as before.
- Combined exchange: the CPMG data used the error mode of the CEST data, *scatter* by default, which can overestimate the noise of a dispersion curve and so give the CPMG data too little weight. CPMG now has its own choice, *Duplicates* by default, as in a CPMG analysis. Generating the files of an existing analysis again can change its results.
- Combined exchange: opening an analysis again put the B₁ distribution, the CEST filters, the error mode, and the CPMG relaxation time and carrier back to their defaults, and the next save or *Generate Experiment Files* used those. Check these settings in analyses that were opened and generated again.
- Combined exchange: the CPMG relaxation time and carrier entered in the form were ignored. For a spectrum without values of its own, 0.04 s and 117 ppm were used. The form now fills in for those spectra, and the page shows the values that a spectrum has.
- CPMG: after *Generate Data Files*, the previous list of experiment files was saved. Opening the page again before a run showed that list, and a run then used it. If you generated files again, left the page and ran the fit later, check the experiments of that fit.
- Spectral density mapping forgot its R₂ source when a mapping that takes R₂,₀ from a CPMG fit was opened again.
- After a peak fitting job failed, it could not be started again until the page was reloaded.
- *Lower Threshold*, shown when a spectrum has no contours, did not draw the spectrum again.
- A password that is too short turned the registration page blank, and an administrator saw "[object Object]". Both now say what is wrong with it.
- The PDF report prepared after a fit was never used by the report button, which made it again after every restart.
- When a session ended while a page was open, saving failed and logs stopped without saying why, and signing in again meant losing unsaved changes. The page now asks for the password in place, keeps the changes and finishes what was waiting.
- CEST, CPMG and combined exchange: an analysis made with *Continue from Run* could not run until its files were generated again, because it lacked the generated data files, and for CPMG all settings. It also showed and used the starting values of the earlier run instead of its final state. It now has its own copy of all files and settings and can run at once. If something cannot be copied, the page says so and no analysis is made.
- The saved configuration of a CEST, CPMG or Exchange analysis could be lost. A save that was interrupted, or ran out of disk space, left a damaged file; CPMG and Exchange then opened with empty settings, and the next save erased the rest. A save now replaces the file whole or not at all, and a damaged file is reported and never overwritten.
- Peak fits with the Gaussian or PV_PV lineshape could lose the peak and save a meaningless position and amplitude without a message, mostly when the peak list has no linewidths. Fits now start from a width of at least two points. Run such a fit again if its residuals are large or a position is far from its peak.
- Neighbouring peaks could be fitted in separate clusters although their fitting windows reached each other, mostly after the radii were made larger. Neither fit knew about the other peak, so heights could be wrong. Such peaks are now fitted together. Run a fit again if peaks in it have a high Q.
- Peak fits could stop at a line that is too narrow when a peak lies halfway between two points, mostly with PV_PV and sometimes with Voigt. The fit matched the points, but the height could be twice as large as it should be, and the amplitude some 10 % too large. A fit that ends with narrow lines is now repeated from wider ones, and the better result is kept. Ratios between planes, and so CEST and CPMG profiles, change very little. Run a fit again if peaks in it are marked as narrower than a point.
- The position of a peak that a fit lost was written into the saved peak table, so the next fit from that table started in the wrong place. The peak now keeps its position.
- A project used both natively and in containers could not be imported ("Path is not available to this account"), because its files held result paths of the other place. The results in the project folder are now used.
- The PDF report of a peak fit failed when the fit form was set to another peak list format than that of the file, as it is after opening the page. The report now uses the saved fit only.
- Restoring the previous peak fit showed no heights until the page was opened again.
- Peak fits saved the χ², reduced χ², AIC and BIC of the last plane for every plane, and weighted them by the contour threshold instead of the noise. Run a fit again to correct them; heights and amplitudes were right.
- Positions and widths that were free to change between planes were saved for the first plane only.
- Peak fitting always used Levenberg–Marquardt, whatever algorithm was chosen, and reported the chosen one. The chosen algorithm now runs in every plane; fits made with the default are unchanged. Nelder–Mead is no longer offered, because it can lose a peak without an error message.
- CEST and CPMG input files could not be written when a peak fit had no error for a height or amplitude.
- Peak fits with the Voigt lineshape had no error for the amplitude and an error of zero for the height, and their linewidths did not match the fitted line. Run these fits again to correct them; heights and amplitudes were right.
- A height whose error could not be estimated was saved with an error of zero, for any lineshape. The error is now missing.
- The installer reported success while the API was still preparing its database. It and `resoflow restart` now wait for the API before they remove old images.
- A short network problem no longer ends an image build: downloads are tried again for several minutes.
- The API health check requested a page the installer turns off, so the container was reported unhealthy.
- With two or more extra directories, host paths under them were not translated to container paths.
- On macOS, Redis ran without the password its clients were given.
- A peak fit that took longer than three minutes was shown as failed while it was still running. It is now failed only after ten minutes without progress, and only if the worker has no task left for it.
- Grid searches of fits with a sample temperature, concentrations or D₂O: the *Methods* page did not recognise the grid axes, so it gave no warning when the minimum was at the edge of the range and showed log axes as linear. Axes now have the name of the parameter and its conditions, and each temperature or concentration has its own axis, surface and warning.
- Methods with a single step: after a run, the *Methods* page showed no committed values, step result, grid landscape or warnings about minima at the edge of a range, and *Starting values* named no step. Earlier runs are corrected when the page is next opened.
- Starting values that apply to one field, temperature or concentration were written to `parameters.toml` without quotes, and ChemEx refused the file.

## 2026.12.0 — 2026-12-11

First release with a version number, in the calendar scheme resoFlow now shares with ChemEx.

### Added

- Peak fitting takes referencing offsets: an X and a Y correction in ppm, added to the peaklist's chemical shifts when the file is read and saved per spectrum. Fixes peaklists referenced slightly off without editing every row.
- Peak fitting can exclude residues: each row of **Loaded Peaks** has a **Fit** checkbox, the exclusion is saved on the spectrum and applies to every later fit. Matched by residue number, so `23`, `23N` and `G23` are the same residue.
- R1 and R2 analyses can exclude a spectrum's planes before fitting: a corrupted or empty delay point is dropped from the decay instead of dragging it, and the exclusions are recorded in `results.json`.
- Residues excluded from a relaxation analysis are now skipped by the fit, not only hidden in the results view. They are matched by residue number.
- The automatic contour base level is 8σ instead of 6σ, so noise ridges stay hidden without raising the threshold by hand.

### Fixed

- Container health checks now survive the build. `podman build` defaults to OCI, whose image config cannot carry `HEALTHCHECK`, so every probe in the Containerfiles was silently dropped. Image builds use Docker format: the API probes `/api/docs`, the web container probes the interface on its configured port, and existing installs gain both at their next rebuild.
- Interactive reports drew residue profiles with axes and A/B markers but no curve for analyses whose results bundle was written by an earlier build. The cached `report_model.json` was reused without checking its schema, and ingest copied that stale model into every rebuild. Cached models now carry `model_schema` and are rebuilt when it differs, ingest derives the new bundle from `results.json` instead of the bundle it replaces, and bundles from the previous parser re-ingest on first view.

### Documentation site

- A Zensical site built from `docs/` in seven sections — Get started, User guide, Concepts, Experiments, Administration, Developer, Reference — published to GitHub Pages, with 29 experiment pages generated from `MODULE_METADATA`.
- The README shrinks to an overview that links the site; the 653-line administration prose moves to Administration pages.
- The user guide splits into one page per screen; Concepts explains the science once and links back to each setting.
- Documentation licensed CC BY 4.0, separate from the GPL-3.0 code.

### Documentation that is checked by the build

- The REST reference renders the exported OpenAPI schema: 182 operations in 18 tag groups, with `openapi.json` published for download.
- Method and parameter TOML examples are docs-owned files; the suite re-emits each one to its own bytes and has ChemEx read it.
- Tests fail if an environment variable or an installer flag the code reads is undocumented, or if the published schema or generated pages go stale.
- The docs CI job builds with warnings as errors and fails if a page references test fixture data.

### Fixed documentation errors

- "ChemEx always runs in ephemeral Podman containers" → the launcher picks `local` or `podman`; installed deployments use `podman`.
- Nine configuration variables added to the reference (`RESOFLOW_LAUNCHER`, `RESOFLOW_USE_CONTAINER`, `RESOFLOW_CHEMEX_WORKERS`, `RESOFLOW_CHEMEX_NATIVE_THREADS`, `RESOFLOW_ENABLE_STRUCTURE_VIEWER`, `RESOFLOW_SELINUX_MOUNT`, `RESOFLOW_KEEP_IMAGES`, `RESOFLOW_IMAGE_CLEANUP`, `PROJECTS_STORAGE_PATH`).
- The stale "Podman 4.0 or higher is required" row now matches the installer: 3.4 or later, Ubuntu 22.04 supported.
- The project index is `project.json`, not `resoFlow.json`.
- `--keep-images` and `--no-image-cleanup` documented.


## ChemEx 2026.9.2 Upgrade & Library Integration

resoFlow has migrated to `chemex==2026.9.2` using a dedicated library execution engine (`resoflow.chemex_api` + `resoflow.engine`).

### Important Note on Numerical Differences vs. Older Runs

When re-running analyses originally conducted on ChemEx 2026.6, you may observe slight numerical differences in parameter values and reported uncertainties:

1. **Uncertainties no longer scaled by reduced $\chi^2$ (B6):**
   - In ChemEx 2026.9, deterministic covariance-derived parameter standard errors (`stderr`) are reported directly from the covariance matrix rather than multiplied by $\sqrt{\chi^2_\text{red}}$.
   - When reduced $\chi^2 > 1$, reported standard errors will appear smaller than under 2026.6; when reduced $\chi^2 < 1$, they will appear larger. This follows upstream SciPy/ChemEx statistical conventions.
2. **Standard parameter default bounds (B10):**
   - ChemEx 2026.9 applies standard finite default bounds to physical parameters (e.g. $S^2 \in [0, 1]$, $p_B \in [0, 1]$, rates $> 0$). Fits that previously hit parameter space edges unconstrained are now cleanly bounded.
3. **Model reparameterisations & Kinetic conventions (B9):**
   - 3-state binding models (`3st_binding_cs`, `3st_binding_if`) use canonical $K_\text{eq}$ and $K_\text{ex}$ parameters.
   - Cross-correlated relaxation `.tc` models use `DW0_AX` and `DW1_AX` instead of legacy `DWP`/`DWM`.
   - Apparent dissociation constants are reported as `KD_APP` (formerly `KD_EFF`).
4. **Statistics field nomenclature (B5):**
   - Monte Carlo and bootstrap intervals are now named percentiles (`percentile_68_lower`, `percentile_68_upper`, `half_percentile_68_width`).
   - MCMC reports credible intervals (`credible_interval_68_lower`, `credible_interval_68_upper`, `half_credible_interval_68_width`).
5. **Historical runs preserved:**
   - Previous 2026.6 run directories and result bundles remain fully supported and readable with their original values, labels, and provenance intact.
