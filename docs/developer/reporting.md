# Reporting pipeline

Reports are HTML rendered from Jinja2 templates and printed to PDF with WeasyPrint. Figures are matplotlib SVG. The full design is in `docs/reporting/weasyprint-design.md`; the coding-agent skill `report-template-change` covers template edits.

## Modules

`backend/app/services/reporting/`:

| Module | Role |
| --- | --- |
| `model.py` | Builds the report data model from the results bundle, separate from rendering |
| `figures.py` | matplotlib figures returned as SVG |
| `render.py` | Renders the templates to HTML and PDF |
| `report_generator.py`, `tasks.py` | Entry points; long reports run as Celery tasks |
| `uncertainty.py` | The uncertainty resolver: GRID → RESAMPLED → COVARIANCE → NONE, and parameter status |
| `kinetics.py` | Derived kinetic quantities with covariance-aware error propagation |
| `formatting.py` | Number formatting and uncertainty-source markers |
| `provenance.py` | The provenance block and resoFlow version |
| `residue_review.py` | Notes, flags and statuses from Pick CEST and Inspect Dispersion |
| `plot_styles.py` | Colour-blind-safe palettes (Okabe–Ito by default) |
| `templates/`, `static/print.css`, `static/screen.css` | Page templates and print styling |

## Templates

`base.html` and `report.html` assemble the report from partials: `_summary.html`, `_statistics.html`, `_kinetic.html`, `_profiles.html`, `_residuals.html`, `_grid_1d.html`, `_spectral_density.html`, `_sequence_rates.html`, `_residue_review.html`, `_provenance.html`, and front and back matter. `print.css` handles running headers, page numbers, tables that split across pages, bookmarks and keep-together rules.

The same HTML is shown in the browser on the report page, with `screen.css`.

## Rules for report changes

- Read data from the report model, never directly from ChemEx files.
- Every uncertainty shown must go through the uncertainty resolver and carry its source marker.
- Escape all user-provided text, such as residue notes and project names.
- Keep the golden reports up to date; `test_weasyprint_reporting.py` and `test_report_model.py` compare against them. The goldens are test data and must stay out of `docs/`.

## Delivery

Small reports render in the request. Larger ones use the asynchronous endpoints: start a task, poll its status, then download. Plot exports follow the same pattern and produce 300 DPI PNG and vector PDF files in a deterministic ZIP.
