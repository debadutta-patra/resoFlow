# Roadmap

Planned work. Nothing on this page is available yet, and plans can change. When an item ships it leaves this page and appears in the [changelog](changelog.md).

| Item | Status | Notes |
| --- | --- | --- |
| NMRPipe processing module | Planned | Process raw spectra, including pseudo-3D CEST and CPMG data, by calling your own NMRPipe installation. resoFlow will not redistribute NMRPipe. |
| HPC launcher | Planned | Run ChemEx fits on a Slurm cluster with Apptainer. The launcher interface exists; the `slurm` launcher raises `NotImplementedError`. See [Execution backends](../administration/execution-backends.md#planned-hpc). |
| NMRbox and multi-user hosting | Planned | Directory access currently assumes one service user, which causes permission problems on shared systems. |
| Automatic CEST minor-dip seeding | In development | The seeder interface ships and the Pick CEST view reads it, but no seeder is registered, so the feature stays invisible. See `frontend/src/lib/cestSeeder.ts`. |

## How this page is kept true

Two claims above are checked by `backend/tests/test_docs_roadmap.py`, so the page cannot claim something is still missing after it ships:

- the `slurm` launcher is still a stub that refuses to run;
- no CEST seeder is registered in the frontend.

The rest is reviewed when a release is prepared: the `release` skill asks for shipped roadmap items to move into the changelog, and the `docs-page` skill catches the opposite — a changelog entry for something this page still calls planned.
