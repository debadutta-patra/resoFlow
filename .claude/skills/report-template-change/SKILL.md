---
name: report-template-change
description: |
  Procedures for changes to the HTML/PDF report (WeasyPrint rendering).
  Use when modifying: backend/app/services/reporting/ (Jinja templates, static/*.css, figures.py, model.py, render.py, report_generator.py).
---

# When to use / when not to

**Use for:**
- Changes to Jinja templates in `backend/app/services/reporting/templates/`
- Changes to CSS in `backend/app/services/reporting/static/` (screen.css, print.css)
- Changes to figure generation in `figures.py`
- Changes to report model in `model.py`
- Changes to rendering pipeline in `render.py`, `report_generator.py`
- Changes to artifact caching in `backend/app/services/results_bundle/artifacts.py` (render_key)

**Do not use for:**
- Frontend-only report viewer changes (use `ui-change-review`)
- Method TOML changes (use `method-toml-change`)
- Parser/bundle changes (use `chemex-output-parser-change`)

---

# Before you start

Read in order:
1. `CLAUDE.md` → Invariants: WeasyPrint rendering
2. `docs/reporting/weasyprint-design.md` — design notes
3. `backend/app/services/reporting/templates/` — Jinja templates
4. `backend/app/services/reporting/static/` — CSS files
5. `backend/app/services/reporting/figures.py` — Plotly → SVG/PNG
6. `backend/app/services/reporting/model.py` — ReportModel
7. `backend/app/services/reporting/render.py` — Jinja env, render_weasy_pdf
8. `backend/app/services/results_bundle/artifacts.py` — render_key, LRU cache
9. `backend/tests/test_weasyprint_reporting.py` — structural PDF tests
10. `backend/tests/test_report_model.py` — model tests
11. `backend/tests/test_figures.py` — figure tests
12. `backend/tests/test_render_key.py` — render key tests
13. `backend/tests/test_report_bundle_cache.py` — cached report invalidation

---

# Steps

## 1. Template changes (`templates/*.html`)

- Edit the Jinja template
- Templates use `StrictUndefined` — missing variables raise at render time
- Test with `test_weasyprint_reporting.py::test_template_smoke_strict_undefined`

## 2. CSS changes (`static/screen.css`, `static/print.css`)

- `screen.css` for HTML report (interactive, sticky headers)
- `print.css` for PDF (page margins, @page rules)
- WeasyPrint uses `print.css` for PDF generation

## 3. Figure changes (`figures.py`)

- Functions return SVG strings (Plotly `to_image(format="svg")`)
- Palette injection via `plot_styles.py` context manager
- Test: `uv run pytest backend/tests/test_figures.py -v`
- Test with custom palettes: `test_weasyprint_reporting.py::test_figures_with_palette_rendering`

## 4. Model changes (`model.py`)

- `ReportModel` and `ResidueRecord` define the template context
- `build_report_model()` in `model.py` constructs model from run directory
- Changes here require template updates

## 5. Render key / artifact caching (`artifacts.py`)

If changing anything that affects report output (template, CSS, figure style, palette, excluded residues, noe_threshold):

```python
# In artifacts.py
REPORT_TEMPLATE_VERSION = "1.0.1"  # bump this
```

The `render_key` includes `template_version`, so bumping it invalidates cached PDFs.

## 6. Run tests

```bash
# Structural PDF tests
uv run pytest backend/tests/test_weasyprint_reporting.py -v

# Model tests
uv run pytest backend/tests/test_report_model.py -v

# Figure tests
uv run pytest backend/tests/test_figures.py -v

# Render key / cache tests
uv run pytest backend/tests/test_render_key.py -v
uv run pytest backend/tests/test_report_bundle_cache.py -v
```

## 7. Visual verification

Generate a PDF and inspect:
```bash
cd backend
uv run python -c "
from app.services.reporting.report_generator import generate_modern_pdf_report
from pathlib import Path
buf = generate_modern_pdf_report(Path('tests/fixtures/chemex_trees/single_step'), 'Test')
Path('/tmp/test_report.pdf').write_bytes(buf.getvalue())
print('Written to /tmp/test_report.pdf')
"
```

Open `/tmp/test_report.pdf` and verify layout, pagination, figures, cross-references.

---

# Traps

| Trap | File / Test | Why it bites |
|------|-------------|--------------|
| **Changed how a value is worked out, and old runs keep the old one** | `model.py` `REPORT_MODEL_SCHEMA_VERSION`, `results_bundle/schema.py` `PARSER_VERSION` | The report reads the stored `results/report_model.json`; bump both, so that bundles are rebuilt |
| **Forgot to bump `REPORT_TEMPLATE_VERSION`** | `artifacts.py:27` | Cached PDFs served instead of new template |
| **Missing variable in template** | `render.py:34` (`StrictUndefined`) | Render fails with `UndefinedError` |
| **CSS not in `print.css`** | `static/print.css` | PDF missing styles that HTML has |
| **Cross-reference resolves to "p. 0"** | `test_weasyprint_reporting.py:213-219` | Pagination not computed before cross-ref |
| **Index table header doesn't repeat** | `test_weasyprint_reporting.py:120-219` | Multi-page index needs `<thead>` repeat |
| **Plotly emits raw SVG (too large)** | `test_weasyprint_reporting.py:332` | Use 300 dpi base64 PNG for dense heatmaps |
| **Matplotlib assembler not retired** | `test_weasyprint_reporting.py:335-349` | `report_generator.py` must not use `PdfPages`, `GridSpec`, `ax.table` |
| **Dark mode figures not themed** | `plot_styles.py`, `figures.py` | PDF uses publication palette; HTML uses screen palette |

---

# Done when

```bash
# All reporting tests pass
uv run pytest backend/tests/test_weasyprint_reporting.py -v
uv run pytest backend/tests/test_report_model.py -v
uv run pytest backend/tests/test_figures.py -v
uv run pytest backend/tests/test_render_key.py -v
uv run pytest backend/tests/test_report_bundle_cache.py -v

# Visual check: PDF renders without errors, cross-refs correct, headers repeat
```

---

# References

- `docs/reporting/weasyprint-design.md` — design notes
- `backend/app/services/reporting/templates/` — Jinja templates
- `backend/app/services/results_bundle/artifacts.py` — render_key, LRU cache
- `backend/tests/fixtures/golden_reports/` — reference outputs (if any)
