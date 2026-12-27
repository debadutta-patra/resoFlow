# Execution backends

ChemEx fits run outside the web server, in a separate process started by a Celery worker. A **launcher** decides how that process is started. resoFlow has two working launchers and one planned.

| Launcher | How a fit runs | Used by |
| --- | --- | --- |
| `podman` | An ephemeral, per-job container from the `resoflow-chemex` image, started through the Podman socket | Installed deployments: the installer sets `RESOFLOW_SELINUX_MOUNT`, which selects this launcher |
| `local` | A child process on the worker's own machine, running `python -m resoflow.engine run job.json` | Development setups, unless configured otherwise |
| `slurm` | Planned: batch jobs on an HPC cluster with Apptainer | Not implemented; selecting it raises an error |

## How the launcher is chosen

1. `RESOFLOW_LAUNCHER`, if set to `local`, `podman` or `slurm`.
2. Otherwise `podman` if `RESOFLOW_USE_CONTAINER` is true or `RESOFLOW_SELINUX_MOUNT` is set.
3. Otherwise `local`.

## What every launcher does

Each fit is described by a `job.json` file in its job directory. The launcher submits it, reports its state, cancels it on request and collects the output. Whichever launcher runs it, the fit:

- runs ChemEx 2026.9.2 as a library in its own process, so a crash cannot take down the worker;
- writes into the analysis's run directory, which resoFlow reads once into a results bundle;
- can be cancelled from the analysis or the dashboard. The API records the request, and the worker that started the fit ends it, so only the worker needs access to Podman.

## Podman launcher

Containers are named deterministically per job, so a cancel or a restarted worker can find them. Host and container paths are translated using `RESOFLOW_HOST_DATA_ROOT` and `RESOFLOW_CONTAINER_DATA_ROOT`. When the worker starts, it removes ChemEx containers left over from an earlier crash.

`RESOFLOW_SELINUX_MOUNT` controls SELinux relabelling of the job's bind mounts. The installer sets it to `true` on Linux and Windows and `false` on macOS, where relabelling is always off. Set it to `false` if relabelling causes permission errors on a host without SELinux.

!!! warning "macOS"
    ChemEx containers are started through the Podman socket, mounted from a host path that does not exist inside the Podman VM. Expect containerised fits on macOS to be a rough edge.

## Performance settings

| Variable | Default | Effect |
| --- | --- | --- |
| `RESOFLOW_CHEMEX_WORKERS` | `auto` | Number of worker processes ChemEx uses for a fit (`chemex fit --workers`) |
| `RESOFLOW_CHEMEX_NATIVE_THREADS` | `auto` | Threads per process for numerical libraries. Keep low when workers is high, to avoid oversubscribing cores. |

A method can override the worker count for one step (**chemex fit --workers** on the Methods tab).

## Planned: HPC

The `slurm` launcher is an extension point for running fits on a cluster: submitting with `sbatch` around an Apptainer image of the ChemEx engine, polling with `squeue`/`sacct`, cancelling with `scancel`, and collecting results over a shared filesystem. See the [Roadmap](../reference/roadmap.md).
