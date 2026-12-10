---
name: structure-viewer-change
description: |
  Procedures for changing the Structure Viewer (ViewSpec, mapping, colouring, linked
  views, 3D rendering) without breaking the app/export colour contract.
  Use when modifying: backend/app/routers/structure.py, backend/app/services/structure/{mapping,metrics,view_spec}.py,
  frontend/src/components/structure/** (except exporting), frontend/src/hooks/useStructureViewer.ts,
  frontend/src/lib/{viewSpec,structureViewer,legend,sequenceTrack}.ts,
  frontend/src/pages/StructureViewer.tsx.
---

# When to use / when not to

**Use for:**
- Adding a metric or changing how metrics are coloured, ranged or labelled
- Changing residue mapping (numbering, offset, chains, models, statuses)
- Adding or changing a ViewSpec field
- Touching the 3D view, table, chart, sequence track, selection or saved views

**Do not use for:**
- Anything under `services/structure/exporters/` → `structure-export-scripts`
- Server-state hooks outside the viewer → `frontend-server-state`
- Pure visual polish of unrelated pages → `ui-change-review`
- New FastAPI routes in general → `api-endpoint`

---

# Before you start

Read in order:
1. `CLAUDE.md` → Structure viewer invariants (ViewSpec canonical, one colour scale, literal exports)
2. `frontend/src/lib/structureViewer.ts` → `resolveColorSpec` / `resolveColorRange` (the single colour resolver)
3. `backend/app/services/structure/view_spec.py` → `ViewSpec` sections + lenient loading
4. `backend/app/services/structure/mapping.py` → parsing, numbering, status derivation
5. `docs/user-guide.md` §Structure viewer — the documented behaviour you must keep true

---

# Procedures

## Add a metric

1. `services/structure/metrics.py` → add to `EXCHANGE_METRICS` (or the analysis-specific list) with `key`, `label`, `unit`, `signed`, `sign_defined`, `section`/`section_prefix`.
2. `mapping.get_metric_values` → extend `_get_exchange_metric_values` if the section key differs from `metric_key`.
3. No frontend change: the resolver reads `MetricInfo.signed`/`sign_defined`; the UI shows the metric by label.
4. Test: `backend/tests/test_structure_mapping.py::test_metrics_endpoint` style assertion + a mapping assertion for one residue.

## Add or change a ViewSpec field

1. `view_spec.py` → the section model, with a default; `StructureSpec`-style parsing is lenient (unknown keys dropped).
2. `frontend/src/lib/viewSpec.ts` → interface, `DEFAULT_VIEW_SPEC`, `normalizeViewSpec` (repair bad values), and both converters.
3. `settingsFromViewSpec` if the flat `ViewerSettings` must expose it (components read flat settings).
4. Persist round-trip: extend `backend/tests/test_structure_view_spec.py` (it asserts the stored blob, not just the response).
5. If exports must honour it, pass it through `exporters/payload.py`.

## Change colour / range logic

1. Change **`lib/structureViewer.resolveColorRange` / `resolveColorSpec` only** — every view consumes it.
2. Mirror the rule in `services/structure/exporters/colors.py` (the Python port).
3. Regenerate goldens: `RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py`, then inspect the diff.
4. Unit tests live in `frontend/src/lib/structureViewer.test.ts` (range, transform, palette, reverse).

## Change mapping / numbering / models

1. `mapping.py` owns it: `parse_structure_file(..., model_index)`, `residue_number`, `sequence_residue_type`, `map_nmr_to_structure`, `auto_detect_offset`.
2. Numbering rule (D5): the offset applies to the **selected** numbering; `label` falls back to `auth` for PDB files and reports `numbering_fallback`.
3. Status rule: `ok` (value present) · `failed` (section present, value null) · `no_data` (section absent) · `missing` (no structure residue).
4. Thread new parameters through **all** callers: `/mapping`, `/auto-offset`, `exporters/payload.py`.
5. Tests: `test_structure_mapping.py` (statuses, auth/label, large offsets, models).

---

# Required checks

```bash
cd frontend && npx tsc -b && npm run test && npm run build
cd backend && uv run pytest tests/test_structure_api.py tests/test_structure_mapping.py \
  tests/test_structure_view_spec.py -q
python3 dev/contrast_audit.py frontend/src/components/structure/*.tsx   # must be 0 failures
```

---

# Traps

| Trap | Why it bites |
|---|---|
| Colouring computed outside `resolveColorSpec` | Chart, 3D, legend and exports drift apart — the original "Min: 4.23" bug |
| Substituting a palette for a signed metric | Users' palette choice silently ignored (all five sequential palettes dead) |
| Adding a `useEffect` that depends on a data-derived callback | Re-runs the fetch forever (770 requests per session) |
| Mutating `project.settings` in place on PATCH | SQLAlchemy sees no change → saved view never persists |
| Rendering an error box *instead of* the Mol\* container | Unmounts the plugin's node; a retry can never draw again |
| Wrapper `div` without `h-full` around `Structure3D` | Mol\* root is `height: 100%` of an auto-height parent → 0px canvas, blank pane |
| Tooltip/legend text colours picked ad hoc | Bare Tailwind tokens must pass both themes (see `ui-change-review`) |

---

# Done when

- [ ] `tsc`, frontend tests, backend structure tests pass
- [ ] Colour changes mirrored in `exporters/colors.py` and goldens regenerated + reviewed
- [ ] New ViewSpec fields round-trip through a save/load test
- [ ] `docs/user-guide.md` §Structure viewer still describes the UI
- [ ] Contrast audit clean for touched components
