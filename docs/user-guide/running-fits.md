# Running and monitoring fits

CPMG, CEST and combined exchange analyses share one action bar above their pages. This page covers starting, following and stopping a ChemEx fit, and the badges that tell you whether the results on screen match the configuration.

## The action bar

| Control | Effect |
| --- | --- |
| **Fit mode** | **Global**: all selected residues share the kinetic parameters (`PB`, `KEX_AB`). **Individual**: each residue is fitted on its own. |
| **Save Config** | Saves the experiments, parameters and method without running |
| **Run ChemEx** | Saves, then queues the fit |
| **Stop Run** | Cancels a queued or running fit |
| **Starting values** | Writes values from the last completed run into the next run's parameters. See [Parameters tab](parameters.md#writing-values-from-the-last-run) |

!!! example "Screenshot placeholder · `running-action-bar`"
    The action bar during a running fit: Fit mode, Run ChemEx disabled, Stop Run, and the run status badges.
    Save as `assets/screens/running-action-bar-light.png` and `-dark.png`.

## What happens when you run

1. resoFlow saves the configuration. The Methods tab checks the method against ChemEx as you edit and lists any issues, so fix those before running.
2. The job is queued on the `chemex` worker queue and appears in the dashboard's **Active runs**.
3. A worker starts ChemEx as a separate process, either directly or in an isolated container, depending on how the server is configured. See [Execution backends](../administration/execution-backends.md).
4. ChemEx writes its output into the analysis's run directory. When it finishes, resoFlow reads the output once into a results bundle, so later visits to **Results** are fast.

## Logs

**Logs** streams the ChemEx log while the job runs and keeps the log of the most recent run afterwards. You can copy it, or download the full log file and the method used.

## Stopping a run

**Stop Run**, or **Cancel** on the dashboard, stops the job. The page shows **Cancelled** once ChemEx has ended, usually after a few seconds. If it says that the fit is still being stopped, the status changes by itself when it has ended. A stopped run has no results. **Restore previous results** brings back the last run that has some, also after several stopped or failed runs.

## Status badges

| Badge | Meaning |
| --- | --- |
| **Config changed since last run** | The configuration on screen differs from the one that produced the results shown |
| **Seeded from `<run>`** | Starting values were inherited from another run; links to it. Shows **(deleted)** if that run no longer exists |
| Stale seed warning | Some starting values were seeded from data that has since changed. Review them on the Parameters tab |

When a new run is in progress, **Results** keeps showing the last completed run, labelled as such.

## Restoring previous results

If a run overwrote results you wanted, **Restore previous results** brings back the run before it, with its log. The newer run is kept in its place, so restoring again returns to it. Your settings stay as they are: if they differ from those of the restored run, **Config changed since last run** says so.

## How long a fit takes

The time grows with the number of residues, the size of any grid, and the number of statistics replicates: each Monte Carlo or bootstrap replicate is one full refit. The Methods tab's pipeline strip estimates each step from the last run's timings, and **Test on 1 residue** measures them quickly. Administrators can raise the number of worker processes (`RESOFLOW_CHEMEX_WORKERS`).
