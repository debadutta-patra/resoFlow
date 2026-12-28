# Structure viewer internals

The structure viewer maps per-residue results onto a structure in the browser (Mol* 5, loaded as a lazy chunk) and exports the same picture as PyMOL and ChimeraX scripts. The original design is in `design-notes/plans/structure-viewer.md`; the coding-agent skills `structure-viewer-change` and `structure-export-scripts` cover changes.

## The ViewSpec is canonical

Everything the user sets (structure, metric, palette, range, representation, scene, camera, saved views) is one versioned **ViewSpec**:

| Side | Location |
| --- | --- |
| Backend | `backend/app/services/structure/view_spec.py` (schema and migration) |
| Frontend | `frontend/src/lib/viewSpec.ts` |
| Storage | `projects.settings.structure_viewer.view_spec` and `saved_views` |

The flat `ViewerSettings` that components read is derived from the ViewSpec with `settingsFromViewSpec`. Never persist both shapes. Legacy flat keys are migrated when read, never written back.

`hooks/useStructureViewer.ts` loads and saves the ViewSpec:

- **Saving starts only after a successful load.** A failed request, or an answer without a view, must never let the autosave write the defaults over the stored view. *Load again* puts what the user chose meanwhile on top of the stored view.
- **The ViewSpec names what is shown.** The default metric and the primary step are written into it once their lists have loaded. An export reads only the ViewSpec, so anything the page shows but does not store is missing from the export.

`Project.settings` is a JSON column: assign a fresh dict and call `flag_modified(project, "settings")`, or the change silently never persists.

## One colour scale

`resolveColorSpec` in `frontend/src/lib/structureViewer.ts` and `backend/app/services/structure/exporters/colors.py` must produce the same colours for the same ViewSpec. Every view goes through the resolver: the 3D view, bar chart, sequence track, legend and exported scripts. No component computes its own range.

The number a colour follows is not always the metric: it is the signed value, its magnitude (**|abs|**) or the log10 of its magnitude (log scale). Compare that number with the range, and show labels in the unit of the metric. The tube width always follows the magnitude, from `representation.min_width` (a share of the thickest part) upwards.

## Drawing in Mol*

`lib/structureQueries.ts` holds every Mol* selection: polymer, side chains, probe atoms and single residues, matched by chain and author number. The Mol* query builder is untyped, so arguments in the wrong order fail only when the query runs; `structureQueries.test.ts` runs each query on a small structure. The preset loads the first model of an ensemble only, so `showModel` loads another model instead of selecting it.

## Mapping and metrics

| Module | Role |
| --- | --- |
| `services/structure/mapping.py` | Matches NMR residue keys to structure residues: numbering scheme, chain, model and offset |
| `services/structure/metrics.py` | The metrics available for each analysis type. For exchange, `expand_exchange_metrics` is the only link between a metric key and a parameter in the results: a key holds the field of a rate, and any other condition only if a step has several (`dw_ab_t25.0`), because saved views store the keys. Kinetics come from the residues if the model gives each its own (`2st_rs`), otherwise from the globals |

## Exporters

`services/structure/exporters/` turns a ViewSpec and its mapping into files:

| Module | Output |
| --- | --- |
| `payload.py`, `model.py` | The resolved data every exporter uses, with the colour value and the tube width of each residue |
| `pymol.py`, `templates/pymol.pml.j2` | PyMOL script |
| `chimerax.py`, `templates/chimerax.cxc.j2` | ChimeraX script and its `.defattr` files, one per attribute |
| `bfactor.py` | Structure file with the metric in the B-factor column |
| `csv.py` | The mapping table |
| `legend.py` | Colour-bar legend |
| `camera.py` | Converts the saved Mol* camera to PyMOL `set_view` and ChimeraX `view matrix camera` |
| `bundle.py` | The everything ZIP |

Scripts are literal: one line per residue, no loops or runtime data structures, and the bundle ships the structure file so scripts run unmodified. Raise `SCRIPT_FORMAT_VERSION` in `model.py` when their form changes.

Both programs run a wrong script without an error, so a clean log proves nothing:

- **PyMOL** reads tube widths from the B-factor column only, and only after `cartoon putty`. The script therefore colours first, copies the metric to `partial_charge`, then writes the widths into B.
- **ChimeraX** keeps one set of control lines per `.defattr` file, so each attribute has its own file.

## Tests

- Golden scripts in `backend/tests/golden/structure_export/` pin the exporters. Regenerate deliberately with `RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py`.
- CI runs the exported scripts in the real PyMOL and measures the colours and tube widths it draws. The same tests exist for ChimeraX, but they are skipped where it is not installed, as in CI. Run them by hand after changing its exporter.
- The structure suite (`test_structure_*.py`) runs on every change in CI.
