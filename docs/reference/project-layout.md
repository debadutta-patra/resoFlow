# Project layout and files

Each project owns a directory on the server. Database records and the project's `project.json` index are written together, so a project directory can be moved to another installation and imported.

## Project directory

```text
<project>/
├── project.json                      Project index: metadata, spectra, analyses
├── cest_fitting/<analysis-uuid>/     CEST analyses
├── cpmg_fitting/<analysis-uuid>/     CPMG analyses
├── exchange_fitting/<analysis-uuid>/ Combined CEST + CPMG analyses
├── processing/<run-uuid>/            Spectra processed from raw Bruker data
└── structures/                       Uploaded or fetched structure files
```

Spectra stay where they are on disk; the project records their paths. Peak positions you save go into a JSON sidecar next to the spectrum.

## Processing run directory

Each processing run holds one experiment, from the copied raw data to the spectrum:

```text
<run-uuid>/
├── acqus, acqu2s, acqu3s       Copied Bruker parameters (for a 2D: acqu2 and audita.txt, no acqu3s)
├── vdlist, vclist, fq3list     Copied lists, as found in the raw folder
├── fid.com, nmrproc.com, join.com  NMRPipe scripts, written by spex
├── run.log                     Output of the scripts
├── recipe.json                 Form values and program versions
├── spectrum.ft2                The processed spectrum
└── lists/                      The list used for the registered spectrum
```

While a run is open the folder also holds the raw data (`ser`) and intermediate files (`fid/`, `ft/`). They are removed when the spectrum is registered. Changing a script here has no effect: resoFlow writes it again from the stored values.

## ChemEx run directory

Each ChemEx analysis directory holds the inputs and outputs of its runs:

```text
<analysis-uuid>/
├── Experiments/      One experiment TOML per spectrum (generated)
├── Data/             Per-residue data files (generated from peak fits)
├── Parameters/       parameters.toml
├── Methods/          method.toml
└── Output/           ChemEx output of the latest run
    ├── <STEP>/       One folder per method step: Parameters, Data, Plots, statistics
    ├── run_info/     Inputs used, parameters_used.toml, restart.toml, run record
    └── results/      resoFlow's results bundle
        ├── manifest.json
        ├── summary.json
        ├── results.sqlite
        └── report_model.json
```

Generated experiment and data files are rebuilt from the spectra and the analysis configuration; edit the configuration in the app, not these files. Plane masks are written into the experiment files as `filter_planes`; raw data is never changed.

## Files you may handle directly

| File | Use |
| --- | --- |
| `project.json` | Import a project into another installation |
| `Parameters/parameters.toml`, `Methods/method.toml` | Inspect, or run with plain ChemEx |
| `Output/run_info/restart.toml` | Start a new run from a run's final state |
| `Output/run_info/parameters_used.toml` | The starting values and bounds ChemEx actually used |
| The reproducible archive | Share or archive a complete run. See [Reports and export](../user-guide/reports-and-export.md#the-reproducible-archive) |

## Server-side locations

| Path | Contents |
| --- | --- |
| `~/.local/share/resoflow/projects` | Default data directory (chosen at install) |
| `~/.config/resoflow/resoflow.env` | Configuration and secrets |
| `~/.local/share/resoflow/backups` | Nightly backups of the database and settings, kept 14 days |
| `~/.local/share/resoflow/scripts` | `resoflow-ctl.sh`, `backup.sh`, `browse-roots.sh` |
| `~/.local/share/resoflow/logs` | Service logs on macOS |
