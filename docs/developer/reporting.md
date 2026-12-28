# Reporting pipeline

Reports are HTML rendered from Jinja2 templates and printed to PDF with WeasyPrint. Figures are matplotlib SVG. The original design is in `design-notes/reporting/weasyprint-design.md`; the coding-agent skill `report-template-change` covers template edits.

## Modules

`backend/app/services/reporting/`:

| Module | Role |
| --- | --- |
| `model.py` | Builds the report data model from the results bundle, separate from rendering |
| `figures.py` | matplotlib figures returned as SVG |
| `render.py` | Renders the templates to HTML and PDF |
| `report_generator.py`, `tasks.py` | Entry points; long reports run as Celery tasks |
| `uncertainty.py` | The uncertainty resolver: GRID → RESAMPLED → COVARIANCE → NONE, and parameter status. It finds errors, samples, grid profiles and bounds by parameter, residue, static field and conditions |
| `kinetics.py` | Error propagation for the derived kinetics. Use it through `resolve_kinetics` in `model.py`, which passes on the samples or the recorded correlation, so the report and the archive agree |
| `formatting.py` | Number formatting and uncertainty-source markers |
| `provenance.py` | The provenance block and resoFlow version |
| `residue_review.py` | Notes, flags and statuses from Pick CEST and Inspect Dispersion |
| `plot_styles.py` | Colour-blind-safe palettes (Okabe–Ito by default) |
| `templates/`, `static/print.css`, `static/screen.css` | Page templates and print styling |

The correlations of a fit without samples come from ChemEx's `Statistics/Covariance/evidence.json`, read by `services/fitting/chemex_output/correlations.py`. ChemEx names the parameters there with ids that cannot be turned back into names, so the module works out the id of each fitted parameter instead.

## Templates

`base.html` and `report.html` assemble the report from partials: `_summary.html`, `_index.html`, `_kinetic.html`, `_sequence_rates.html`, `_profiles.html`, `_residuals.html`, `_spectral_density.html`, `_statistics.html`, `_grid_1d.html`, `_residue_review.html`, `_provenance.html`, and front and back matter. A fit with several steps uses `_step_section.html` once per step in place of the partials from the index to the grid scans. `print.css` handles running headers, page numbers, tables that split across pages, bookmarks and keep-together rules.

The same HTML is shown in the browser on the report page, with `screen.css`.

## Rules for report changes

- Read data from the report model, never directly from ChemEx files.
- Every uncertainty shown must go through the uncertainty resolver and carry its source marker.
- Never fill a gap with a typical or assumed value. Leave the element out, or say that there is no value.
- Do not shorten a list silently. If a limit is needed, as in the table of couplings, state it in the heading.
- A parameter can have several values in one step, one for each temperature or concentration. Ask the resolver for its `condition_sets` and show each value with its conditions; the bare name has no value then.
- Escape all user-provided text, such as residue notes and project names.
- Keep the golden reports up to date; `test_weasyprint_reporting.py` and `test_report_model.py` compare against them. The goldens are test data and must stay out of `docs/`.

## Versions and caches

Report models and PDF files are stored in the results bundle. After a change, raise the version that makes older ones invalid, or existing runs keep the old output:

| Constant | Raise it when |
| --- | --- |
| `REPORT_TEMPLATE_VERSION` in `results_bundle/artifacts.py` | Templates, styles, figures or number formatting change |
| `REPORT_MODEL_SCHEMA_VERSION` in `reporting/model.py` | The fields of the report model, or how it works out their values, change |
| `PARSER_VERSION` in `results_bundle/schema.py` | The parser reads a value, error or status differently. See [Results bundle](results-bundle.md#fingerprints-and-rebuilding) |

## Delivery

Small reports render in the request. Larger ones use the asynchronous endpoints: start a task, poll its status, then download. Plot exports follow the same pattern and produce 300 DPI PNG and vector PDF files in a deterministic ZIP.
