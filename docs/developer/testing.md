# Testing

## Backend

```bash
cd backend
uv run pytest                        # everything, one test at a time
uv run pytest -n auto --dist worksteal   # everything, on all cores, as CI does
uv run pytest -m "not slow"          # skip slow tests
uv run pytest tests/test_structure_*.py
```

Tests run in parallel, so each must keep its files in `tmp_path` and leave `tests/fixtures/` as it is. Copy a fixture before running code that writes to it. `tests/conftest.py` makes password hashing cheap, as most API tests create accounts.

The suite covers ChemEx method emission and parsing, the output-tree parser against recorded fixtures, statistics and uncertainty resolution, file-system path-traversal protection, dashboard scoping between users, export and report generation, spectral density mapping, and the structure viewer.

## Frontend

```bash
cd frontend
npm run lint
npm run test        # Vitest
npm run build       # tsc -b && vite build
```

Most tests run on plain modules. Component tests that need a DOM opt in per file with a `@vitest-environment jsdom` docblock (see `src/components/FileBrowserModal.test.tsx`), which keeps the pure-logic suites fast. jsdom cannot open a `<dialog>`, so `src/testing/setup.ts` adds opening, closing and Escape for every test. It lays nothing out: check the position and size of a dialog in a browser.

Each main screen has a test beside it that works the page the way a person does: it clicks and types, then checks what was sent to the server and what the page says. The server is a mock of `src/services/api`; `src/testing/fakeServer.ts` answers its requests by path and builds the errors a FastAPI server returns. `src/components/ChemexEditors.test.tsx` runs the same tests on the CEST and the CPMG editor.

## Contract and golden tests

| Kind | What it pins | Update with |
| --- | --- | --- |
| TOML contract | Byte-identical method and parameter TOML from backend and frontend | See [TOML contract](toml-contract.md) |
| Docs examples | Every method example shown in these docs | `uv run pytest tests/test_method_docs_examples.py` |
| Structure export goldens | PyMOL and ChimeraX scripts | `RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py` |
| Golden reports | Report output | Regenerate with the reporting suite, `test_weasyprint_reporting.py` and `test_report_model.py` |
| ChemEx baselines | Parity with plain ChemEx for shipped experiments | The parity suite, `test_chemex_parity_*.py` groups |
| SDM bias table | The approximation-cost table in the docs | `test_round_trip_bias_table` in `test_sdm_mapping.py` |

!!! warning "Test fixtures are not for distribution"
    The spectra-derived data in the repository's test fixtures is for tests only. Do not copy, include or reference it in the documentation, screenshots or example downloads; the CI docs job fails if a docs page so much as names the fixtures directory.

## Accessibility

```bash
python3 dev/contrast_audit.py          # WCAG AA check of text colours in both themes
python3 dev/contrast_audit.py --fix    # write text-… dark:text-… pairs
```

Keep it at zero failures.

## Export smoke tests

```bash
pymol -cq view.pml
chimerax --nogui --exit --script view.cxc
```

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and `feat/**` and on pull requests:

| Job | Runs | Blocking |
| --- | --- | --- |
| Backend tests | All tests except those marked `slow`, then the slow tests | The non-slow suite blocks; slow parity tests remain informational while collecting CI history |
| Frontend checks | Lint, Vitest, build | Yes |
| Export scripts | Exported scripts in PyMOL | Yes |
