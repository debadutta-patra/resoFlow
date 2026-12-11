# Roadmap

Planned work. Nothing on this page is available yet, and plans can change.

| Item | Status | Notes |
| --- | --- | --- |
| NMRPipe processing module | Planned | Process raw spectra, including pseudo-3D CEST and CPMG data, by calling your own NMRPipe installation. resoFlow will not redistribute NMRPipe. |
| HPC launcher | Planned | Run ChemEx fits on a Slurm cluster with Apptainer. The launcher interface exists; the `slurm` launcher is a stub. See [Execution backends](../administration/execution-backends.md#planned-hpc). |
| NMRbox and multi-user hosting | Planned | Directory access currently assumes one service user, which causes permission problems on shared systems. |
| Automatic CEST minor-dip seeding | In development | An interface for seeders exists behind a development flag; no seeder ships yet. |
| Static REST API reference | Planned | A published copy of the OpenAPI schema in these docs. |

<!-- TODO(docs): keep this page in step with GitHub issues or milestones once they exist. -->
