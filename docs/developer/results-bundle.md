# Results bundle and output parsing

ChemEx writes plain text and TOML files. Re-reading them on every visit to the Results page was slow, so resoFlow reads each run's output once into a **results bundle** and serves everything from it. The coding-agent skill `chemex-output-parser-change` covers changes to the parser.

## Parsing ChemEx output

`backend/app/services/fitting/chemex_output/` turns an output tree into structured data:

| Module | Reads |
| --- | --- |
| `layout.py`, `locate.py` | Where steps, groups and files are, for both the 2026.6 and 2026.9 layouts |
| `parameters.py` | Fitted parameters per step |
| `data.py` | Per-residue profiles, fits and residuals |
| `grid.py`, `grid_parser.py`, `grid_parser_v2.py` | Grid search results |
| `statistics.py`, `statistics_dir.py` | Monte Carlo, bootstrap and MCMC outputs |
| `provenance.py` | `run_info/`, including `parameters_used.toml` |

The parser is tested against recorded output trees kept with the test suite, for both the 2026.6 and 2026.9 layouts, and against baselines comparing it with plain ChemEx. Those trees are test data, not documentation material: never copy them into `docs/`.

## The bundle

`backend/app/services/results_bundle/` writes, inside the run's `results/` folder:

| File | Contents |
| --- | --- |
| `manifest.json` | Bundle schema version, parser version, fingerprint and the list of artifacts |
| `summary.json` | Run-level summary for the Results page |
| `results.sqlite` | Relational tables for per-residue, per-step and per-replicate queries |
| `report_model.json` | The data model reports are rendered from. It names the folder of MCMC and resampling samples instead of containing them |

Ingestion is atomic: a bundle is written to a temporary location and moved into place, so a reader never sees a half-written bundle.

## Fingerprints and rebuilding

```text
bundle_fingerprint = sha256(parser_version, bundle_schema, sorted((relpath, size, mtime_ns)))
```

The fingerprint changes when the output files change or when a new resoFlow version changes the parser or the schema. A stale bundle is rebuilt; fingerprints are cached in-process for 60 seconds to avoid repeated directory scans.

Rebuild in bulk with the admin CLI:

```bash
cd backend
uv run python -m app.cli rebuild-bundles --all
uv run python -m app.cli rebuild-bundles --project <project-uuid>
uv run python -m app.cli rebuild-bundles --analysis <analysis-uuid> --force
```

In a deployment, run the same command inside the API container with `podman exec`.

## Older runs

Runs made before the bundle existed are migrated lazily: the first read builds the bundle. Runs from ChemEx 2026.6 keep their original values, labels and provenance.
