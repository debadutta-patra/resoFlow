# ChemEx integration

resoFlow calls ChemEx as a Python library, not through its command line, but always in a separate process. The design is recorded in `design-notes/plans/chemex-2026.9-library.md`; this page summarises how it works today.

## Why a separate process

Running ChemEx inside the API or a Celery worker is unsafe: statistics and MCMC start process pools, which Celery's daemonic workers cannot do; ChemEx changes `os.environ` and holds global state; and a long fit cannot be cancelled cleanly inside a thread. A fit therefore always runs as its own process, which also lets it run on another machine later.

Short calls without side effects run in the API process: the module registry, model lists, parameter inspection and method validation.

## The pieces

| Module | Role |
| --- | --- |
| `resoflow/chemex_api/spec.py` | `FitJobSpec`: experiments, parameters, method, model, selection, execution settings and parameter overrides. Serialises to `job.json` and renders the equivalent `chemex fit` command |
| `resoflow/chemex_api/session.py` | Builds a ChemEx analysis session; `inspect_parameters` and `validate_inputs` for the UI |
| `resoflow/chemex_api/fit.py` | `run_fit`: mirrors ChemEx's own `run()` step by step and delegates the fit to ChemEx |
| `resoflow/chemex_api/simulate.py` | `run_simulation`, used by parity tests and simulated data |
| `resoflow/chemex_api/progress.py` | Hooks ChemEx's progress reporters to emit progress events |
| `resoflow/chemex_api/compat.py` | Pins the ChemEx version and checks that every hook resoFlow uses exists with the expected signature |
| `resoflow/chemex_api/plugins.py` | Registers resoFlow's own experiment modules, such as `cpmg_15n_rc` |
| `resoflow/chemex_api/defaults.py` | ChemEx default values and bounds per model, for the Parameters tab |
| `resoflow/engine/` | `python -m resoflow.engine {version, validate, run} job.json` |
| `backend/app/services/fitting/launchers/` | `local`, `podman` and `slurm` (stub) launchers: submit, poll, cancel, collect |

## The job directory is the only interface

A running fit and resoFlow communicate only through files in the job directory:

| File | Direction | Contents |
| --- | --- | --- |
| `job.json` | in | The `FitJobSpec` |
| Experiment, parameter and method TOML | in | The inputs ChemEx reads; parameter overrides become an extra `overrides.toml` parameter file |
| `progress.jsonl` | out | One JSON progress event per line: fit iterations with χ², and grid, resampling and MCMC progress |
| `heartbeat` | out | A timestamp rewritten regularly; a stale heartbeat marks the job as lost |
| `engine.log` | out | The engine's console output, streamed into the analysis log |
| Output tree | out | Identical to what `chemex fit` writes, including `run_info/` and `restart.toml` |
| `engine_result.json` | out | Status, exit code, ChemEx version, the equivalent command and final values |

No pipes, shared memory or database access cross this boundary, so the same engine runs locally, in a container, or on a cluster node.

## Fidelity

`run_fit` follows ChemEx's `run()` in the same order and lets ChemEx do the fit itself. The equivalent `chemex fit …` command is recorded with every run, so any resoFlow run can be replayed with the plain ChemEx command line.

## Upgrading ChemEx

The version is pinned in `backend/pyproject.toml` and checked by `compat.py`. A bump means:

1. Change the pin and run `uv sync`.
2. Run the version-guard and hook tests; fix any moved symbols in `compat.py`.
3. Run the parity tests against the baseline fixtures and review numerical differences.
4. Check the output parser against the new output layout.
5. Record user-visible differences in the changelog, as was done for 2026.9.

The plan document keeps a checklist for future ChemEx bumps.

## Command-line use

```bash
python -m resoflow.engine version          # versions and environment check
python -m resoflow.engine validate job.json
python -m resoflow.engine run job.json
python -m resoflow.preflight -e Experiments/*.toml -p Parameters/parameters.toml -d 2st
```

`preflight` prints which parameters are shared across experiments for a given model.
