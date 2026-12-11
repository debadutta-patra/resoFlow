---
name: chemex-output-parser-change
description: |
  Procedures for changing ChemEx output parsing, results bundle ingestion, or the parser version.
  Use when modifying: backend/app/services/fitting/chemex_output/*, backend/app/services/results_bundle/ingest.py,
  backend/app/services/results_bundle/run_overview.py, backend/app/services/results_bundle/store.py,
  backend/app/services/results_bundle/schema.py, backend/app/services/fitting/chemex_parser.py,
  or backend/app/services/fitting/cest_tasks._parse_chemex_output.
---

# When to use / when not to

**Use for:**
- Any change to `backend/app/services/fitting/chemex_output/` (parser, layout, models, data, grid, statistics, provenance, locate, parameters)
- Any change to `backend/app/services/results_bundle/` (ingest.py, run_overview.py, store.py, schema.py, fingerprint.py, artifacts.py, tasks.py)
- Changes to `backend/app/services/fitting/chemex_parser.py` (legacy parser)
- Changes to `backend/app/services/fitting/cest_tasks.py` function `_parse_chemex_output`

**Do not use for:**
- Frontend-only changes to result display (use `ui-change-review`)
- Adding a new experiment type (use `add-experiment-module`)
- Report template changes (use `report-template-change`)

---

# Before you start

Read in order:
1. `CLAUDE.md` → Invariants (UUID routes, dual-write, uncertainty precedence, residue keys)
2. `backend/app/services/results_bundle/schema.py` — `BUNDLE_SCHEMA_VERSION`, `PARSER_VERSION`
3. `backend/app/services/results_bundle/fingerprint.py` — fingerprint includes `PARSER_VERSION`
4. `backend/app/services/fitting/chemex_output/layout.py` — two layout versions
5. `backend/tests/test_no_reparse_on_get.py` — GET serves from bundle only
6. `backend/tests/test_chemex_parser_parity.py` — parity between 2026.6 and 2026.9 fixtures

---

# Steps

## 1. Understand the change scope

Identify which layer you're touching:
- **Parser layer** (`chemex_output/parser.py`, `chemex_output/*.py`): Raw tree → typed models
- **Ingest layer** (`results_bundle/ingest.py`): Typed models → SQLite bundle + manifest.json
- **Bundle schema** (`results_bundle/schema.py`): Version constants, Pydantic models, DDL
- **API layer** (`analysis.py` GET endpoints): Serve from bundle via `store.get_summary` / `store.get_residue`

## 2. If changing what ingest writes to the bundle

### 2.1 Bump `PARSER_VERSION` in `schema.py`

```python
# backend/app/services/results_bundle/schema.py
PARSER_VERSION = "2026.9.2-p3"  # pN: describe what changed
```

Convention: `YYYY.M.P-pN` where `pN` is a patch number for ingest-format changes on the same ChemEx version. See `git log -p -- backend/app/services/results_bundle/schema.py` for history.

### 2.2 Update `BUNDLE_SCHEMA_VERSION` if SQLite DDL changes

Only bump `BUNDLE_SCHEMA_VERSION` (integer) if you add/remove/rename tables or columns in `SQLITE_INIT_DDL`. A parser-version bump alone does **not** require a schema-version bump.

### 2.3 The fingerprint will change automatically

`fingerprint.py` includes `PARSER_VERSION` in the hash. Existing `results/` bundles become stale and will be re-ingested on next GET (lazy migration) or by `ingest_results_task`.

## 3. If changing parser output models (`chemex_output/models.py`)

- Run parity tests: `uv run pytest backend/tests/test_chemex_parser_parity.py -v`
- Run output layout tests: `uv run pytest backend/tests/test_chemex_output_layout.py -v`
- Run locate tests: `uv run pytest backend/tests/test_chemex_output_locate.py -v`

## 4. If changing ingest logic (`results_bundle/ingest.py`)

- Run atomic ingest tests: `uv run pytest backend/tests/test_ingest_atomic.py -v`
- Run lazy migration tests: `uv run pytest backend/tests/test_lazy_migration.py -v`
- Run bundle equivalence tests: `uv run pytest backend/tests/test_bundle_equivalence.py -v`
- Run report bundle cache tests: `uv run pytest backend/tests/test_report_bundle_cache.py -v`

## 5. If changing GET endpoints (`routers/analysis.py`)

- Run no-reparse test: `uv run pytest backend/tests/test_no_reparse_on_get.py -v`
- Verify ETag/304 behavior still works

## 6. Regenerate fixtures if needed

The fixtures in `backend/tests/fixtures/` are **committed test data**, not generated on the fly. If your change alters the expected parser output for a fixture:

1. Update the fixture directory under `chemex_trees/` or `chemex_trees_2026_9/`
2. Run the affected tests to confirm they pass with the new fixture
3. Do NOT modify `baselines/2026.6.1/` — those are historical reference outputs

---

# Traps

| Trap | File:Line / Test | Why it bites |
|------|------------------|--------------|
| **Stale bundles served after parser change** | `schema.py:13`, `fingerprint.py:99` | Forgot to bump `PARSER_VERSION`; fingerprint doesn't change, old `results/` reused |
| **GET re-parses raw tree** | `test_no_reparse_on_get.py:106-112` | Added parsing logic to GET endpoint instead of using `store.get_summary` |
| **Global kex/pB copied onto every residue** | `parser.py:342-366` | "Fallback to global parameters" — per-residue values derived, not stored |
| **Later method steps hold kex fixed** | `cpmg_15n_ip` STEP2 in fixtures | Parser must not assume kex varies in every step |
| **Per-residue "individual" fits** | `chemex_parser.py` (legacy) | `Output/<residue>/…` handled by legacy path; `parse_output_tree` may not cover |
| **`is_fixed` / `is_constrained` / `is_derived` flags** | `models.py:UncertaintyValue` | Consumers (report, UI) must respect these; don't treat derived as fitted |
| **Two output layouts (2026.6 vs 2026.9)** | `layout.py:17-96` | Detection order: run.toml → outcome.toml → Grid artifacts → Groups/All/ |
| **Changing `BUNDLE_SCHEMA_VERSION` without migration** | `schema.py:12` | Breaks existing bundles; only bump for DDL changes |

---

# Done when

All these test files pass:

```bash
# Parser & layout parity
uv run pytest backend/tests/test_chemex_parser_parity.py -v
uv run pytest backend/tests/test_chemex_output_layout.py -v
uv run pytest backend/tests/test_chemex_output_locate.py -v
uv run pytest backend/tests/test_chemex_output_protocol.py -v

# Bundle ingestion & equivalence
uv run pytest backend/tests/test_ingest_atomic.py -v
uv run pytest backend/tests/test_lazy_migration.py -v
uv run pytest backend/tests/test_bundle_equivalence.py -v
uv run pytest backend/tests/test_report_bundle_cache.py -v
uv run pytest backend/tests/test_run_overview.py -v

# API contract: no re-parse on GET
uv run pytest backend/tests/test_no_reparse_on_get.py -v

# Statistics & grid
uv run pytest backend/tests/test_statistics_parser.py -v
uv run pytest backend/tests/test_grid_parser.py -v
uv run pytest backend/tests/test_grid_parser_v2.py -v
```

Also run a quick smoke test of the full stack if possible:
```bash
cd backend && uv run uvicorn app.main:app --reload &
cd frontend && npm run dev &
# Visit a completed analysis results page; verify bundle loads, ETag works
```

---

# References

- `CLAUDE.md` → Invariants: dual-write DB + `project.json`, uncertainty precedence, residue keys via `SpinSystemKey`
- `design-notes/REPO_GRAPH.md` — repository structure
- `backend/app/services/fitting/chemex_output/` — parser modules
- `backend/app/services/results_bundle/` — bundle modules
