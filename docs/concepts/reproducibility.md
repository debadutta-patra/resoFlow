# Reproducibility and provenance

A fitted exchange rate is only as trustworthy as your ability to show how it was obtained. resoFlow records the inputs, software versions and random seeds of every run, keeps ChemEx's own output untouched, and can package everything into a self-checking archive.

## What is recorded for each run

| Record | Where | Contents |
| --- | --- | --- |
| Inputs | The run directory, and `inputs/` in the archive | The experiment, parameter and method files exactly as ChemEx received them |
| Effective starting values | ChemEx's `run_info/parameters_used.toml` | Every parameter's starting value and bounds as ChemEx applied them, including its own defaults |
| ChemEx output | The run's `Output` folder, and `chemex_output/` in the archive | ChemEx's unmodified output tree |
| Run record | **Run Provenance & Execution Details** on the Results page; ChemEx's `run_info/run.toml`, in the run's `Output` folder and in `chemex_output/` in the archive | ChemEx version, the command, the execution date and the random seeds; the file also has the Python version and the input files |
| Versions | Reports; archive | resoFlow and ChemEx versions; reports also have the resoFlow commit, if known, and the SHA-256 hashes of the input files |
| Seeds | The method file | Every differential-evolution, Monte Carlo, bootstrap and MCMC seed, as a 64-bit integer |
| Review state | The analysis configuration; reports | CEST picks, residue statuses, masks, notes and flags |
| Seeding | The run header | **Seeded from `<run>`** when starting values were inherited |

## The results bundle

When a run finishes, resoFlow reads ChemEx's output once and writes a **results bundle** beside it: `summary.json`, `results.sqlite` and `report_model.json`, described by `results/manifest.json`. The Results page, reports and exports read the bundle instead of re-parsing ChemEx's text files.

Each bundle carries a fingerprint: a SHA-256 hash of the parser version, the bundle schema and the size and modification time of every output file. If the output changes, or a newer resoFlow reads it differently, the fingerprint no longer matches and the bundle is rebuilt. An update can therefore correct a value, an error or a status that an older version showed, without running the fit again. ChemEx's own output stays as it is. Administrators can rebuild bundles in bulk; see [Command-line reference](../reference/cli.md#rebuilding-results-bundles).

## The reproducible archive

The archive described in [Reports and export](../user-guide/reports-and-export.md#the-reproducible-archive) contains the inputs, ChemEx output, statistics, report, machine-readable results and a `MANIFEST.json` with a SHA-256 checksum for every file. Entries are sorted and carry a fixed timestamp, so the same run always produces a byte-identical archive. A reader can verify that no file was altered and rerun the inputs with the same ChemEx version.

## Fidelity to ChemEx

resoFlow runs ChemEx as a library, but it aims to give the same numbers as the same files run with the `chemex` command. The run record includes the command line for that reason. resoFlow's own additions, such as derived kinetics, uncertainty resolution and regime badges, are labelled as resoFlow-derived.

## ChemEx versions

resoFlow pins one ChemEx version, currently **2026.9.2**. Runs made with older versions stay readable, with their original values, labels and provenance. Re-running an old analysis with a newer ChemEx can change the numbers. Between 2026.6 and 2026.9:

- **Covariance errors** are no longer scaled by the square root of the reduced χ². They are smaller than before when reduced χ² > 1 and larger when it is < 1.
- **Default bounds** are finite for physical parameters, for example S² and pB in [0, 1] and rates above 0. Fits that ran unbounded into a parameter edge are now bounded.
- **Model parameters**: three-state binding models use `KEQ` and `KEX`; temperature-coefficient models use `DW0_AX` and `DW1_AX` instead of `DWP`/`DWM`; the apparent dissociation constant is `KD_APP` (formerly `KD_EFF`).
- **Statistics names**: Monte Carlo and bootstrap report percentile intervals; MCMC reports credible intervals.

The [Changelog](../reference/changelog.md) lists these changes.

## Checklist for a publication

- [ ] Report the ChemEx version, kinetic model, experiment modules and method steps.
- [ ] State which uncertainty method each value uses; resoFlow marks the source.
- [ ] Keep the reproducible archive with the paper's data.
- [ ] Note any residues excluded and why; resoFlow lists exclusions and reasons in the report.
- [ ] Cite ChemEx and resoFlow. See [Citing resoFlow](../reference/citing.md).
