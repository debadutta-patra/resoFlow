# Structure viewer internals

The structure viewer maps per-residue results onto a structure in the browser (Mol* 5, loaded as a lazy chunk) and exports the same picture as PyMOL and ChimeraX scripts. The design is in `docs/plans/structure-viewer.md`; the coding-agent skills `structure-viewer-change` and `structure-export-scripts` cover changes.

## The ViewSpec is canonical

Everything the user sets (structure, metric, palette, range, representation, scene, camera, saved views) is one versioned **ViewSpec**:

| Side | Location |
| --- | --- |
| Backend | `backend/app/services/structure/view_spec.py` (schema and migration) |
| Frontend | `frontend/src/lib/viewSpec.ts` |
| Storage | `projects.settings.structure_viewer.view_spec` and `saved_views` |

The flat `ViewerSettings` that components read is derived from the ViewSpec with `settingsFromViewSpec`. Never persist both shapes. Legacy flat keys are migrated when read, never written back.

`Project.settings` is a JSON column: assign a fresh dict and call `flag_modified(project, "settings")`, or the change silently never persists.

## One colour scale

`resolveColorSpec` in `frontend/src/lib/structureViewer.ts` and `backend/app/services/structure/exporters/colors.py` must produce the same colours for the same ViewSpec. Every view goes through the resolver: the 3D view, bar chart, sequence track, legend and exported scripts. No component computes its own range.

## Mapping and metrics

| Module | Role |
| --- | --- |
| `services/structure/mapping.py` | Matches NMR residue keys to structure residues: numbering scheme, chain, model and offset |
| `services/structure/metrics.py` | The metrics available for each analysis type. For exchange, `expand_exchange_metrics` is the only link between a metric key and a parameter in the results: a key holds the field of a rate, and any other condition only if a step has several (`dw_ab_t25.0`) |

## Exporters

`services/structure/exporters/` turns a ViewSpec and its mapping into files:

| Module | Output |
| --- | --- |
| `payload.py`, `model.py` | The resolved data every exporter uses |
| `pymol.py`, `templates/pymol.pml.j2` | PyMOL script |
| `chimerax.py`, `templates/chimerax.cxc.j2` | ChimeraX script and its `.defattr` files, one per attribute |
| `bfactor.py` | Structure file with the metric in the B-factor column |
| `csv.py` | The mapping table |
| `legend.py` | Colour-bar legend |
| `camera.py` | Converts the saved Mol* camera to PyMOL `set_view` and ChimeraX `view matrix camera` |
| `bundle.py` | The everything ZIP |

Scripts are literal: one line per residue, no loops or runtime data structures, and the bundle ships the structure file so scripts run unmodified.

## Tests

- Golden scripts in `backend/tests/golden/structure_export/` pin the exporters. Regenerate deliberately with `RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py`.
- CI runs the exported scripts in real PyMOL (and ChimeraX where available).
- The structure suite (`test_structure_*.py`) runs on every change in CI.
