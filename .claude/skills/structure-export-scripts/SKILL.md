---
name: structure-export-scripts
description: |
  Procedures for the PyMOL / ChimeraX / CSV / B-factor / bundle exporters, including golden
  files and smoke runs against the real programs.
  Use when modifying: backend/app/services/structure/exporters/**,
  backend/tests/test_structure_export_golden.py, backend/tests/test_structure_camera_export.py,
  backend/tests/test_structure_bfactor_export.py, backend/tests/golden/structure_export/**.
---

# When to use / when not to

**Use for:**
- Changing what a generated `.pml` / `.cxc` / `.defattr` / B-factor structure contains
- Adding an export format or a file to the ZIP bundle
- Changing the camera conversion or palette emission
- Updating golden fixtures

**Do not use for:**
- Changing what is *mapped* or *coloured* (that is `structure-viewer-change`; the exporters only render it)
- The Export panel buttons (that is the frontend; only the POST payload changes here with a spec change)

---

# Before you start

1. `CLAUDE.md` → "Exports are literal", "One colour scale"
2. `backend/app/services/structure/exporters/model.py` → `ResolvedExport` (what every exporter receives)
3. `backend/app/services/structure/exporters/payload.py` → the single place the bundle is read
4. `backend/tests/golden/structure_export/` → current expected output

---

# Program quirks (learned by running the real binaries)

| Program | Quirk | Consequence |
|---|---|---|
| PyMOL | The `cartoon_putty_*` settings do nothing on their own: putty is a **cartoon type** | Emit `cmd.cartoon("putty", "structure")` |
| PyMOL | A putty width comes only from **B**. Transform 3 clamps negative B to 0 and draws most positive values at the maximum | Colour first, copy the metric to `partial_charge`, write literal widths into B, use transform 7 (B as it is) |
| PyMOL | `cartoon_putty_radius` is set per object. On a selection it only logs a warning | Give residues without a value their own width in B |
| PyMOL | `/A/14` means object A, segment 14. It matches nothing and **raises no error** | `structure and chain A and resi 14`, with a negative number escaped (`resi \-5`) |
| PyMOL | `ramp_new name, map, range, color` takes **parallel lists**, not `(value,color)` pairs | Build `[positions], [names]` |
| PyMOL | `spectrum b, <palette>` splits an unknown name on `_` and looks up colours | Pass a **space-separated list of colour names** you defined with `set_color` |
| PyMOL | `set_color` takes **0…1 floats**, not 0…255 ints | `[0.733, 0.733, 0.733]` |
| PyMOL | A `.pml` line is split on `;`, including inside comments | **No semicolons in comments**; one statement per line |
| PyMOL | Multi-line Python (`if:` + indented body) breaks (lines run individually) | Keep Python one-liners |
| ChimeraX | `.defattr` data lines need `<tab> atomspec <tab> value` — the **leading tab** marks a data line | `f"\t/A:14\t6.523000"` |
| ChimeraX | Atom specs have no insertion-code slot | Drop icodes, list them in a comment |
| ChimeraX | `palette "<name>"` for an unknown name tries to fetch from **colourlovers.com** | Emit an explicit colormap: `0.000,#374eb8:0.500,#ffffff:1.000,#df3b3b` |
| ChimeraX | `color byattribute` takes `range min,max` (not `minColorValue`/`maxColorValue`) and has no `midColorValue` in older builds | Use `range`; the symmetric range already centres zero |
| ChimeraX | `worm` is an alias for `cartoon byattribute`; passing `byattribute` again duplicates it | Emit `cartoon byattribute r:<attr> …` |
| ChimeraX | `min:`/`max:` way points stretch the attribute to the data, so a signed metric is thinnest at its most negative value | Write the literal width as `resoFlow_width` and map it to itself: `0.2:0.2 1.5:1.5` (from the docs and source, not run) |
| ChimeraX | The `.defattr` reader keeps one set of control lines per file, so several `attribute:` sections all get the last name (from the source, not run) | One file per attribute |
| Both | The colour range of an \|abs\| or log view is over \|value\| or its log10 | Write `ResolvedExport.color_value`, never the raw value, and keep the signed metric in `partial_charge` / `resoFlow_metric` |

---

# Procedures

## Change an exporter

1. Keep `ResolvedExport` as the only input — no DB or ViewSpec access inside an exporter.
2. Render through the Jinja template (`templates/*.j2`) or emit tab-separated text; never embed runtime data structures.
3. Regenerate goldens and **read the diff**:
   ```bash
   RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py
   git diff backend/tests/golden/structure_export/
   ```
4. Run the live smoke tests (they skip when the binary is absent):
   ```bash
   uv run pytest tests/test_structure_export_golden.py tests/test_structure_camera_export.py -q \
     -k "runs_without_errors or accepts_the_view or drawn_in_pymol"
   ```
   They assert the program log is free of `Error`/`Traceback` — `pymol -cq` exits 0 even on script errors, so the log is the real assertion. A clean log is not enough either: `test_width_and_colour_drawn_in_pymol` measures the colours and tube radii.

## Add a bundle file

`bundle.py` composes the other exporters (`PyMOLExporter().build()`, …), the structure bytes, `legend.png` and `README`. Add the file there and to the README's file list; the API returns the zip unchanged.

## Camera

`camera.py` converts a Mol\* pose to PyMOL's 18-value `set_view` (column-major model→camera rotation, rotation origin, signed fov) and ChimeraX's 12-value `view matrix camera` (row-major rotation + translation). It is **best effort**: validate with `test_structure_camera_export.py`, which round-trips through PyMOL's `get_position()`.

---

# Required checks

```bash
cd backend
uv run pytest tests/test_structure_export_golden.py tests/test_structure_camera_export.py \
  tests/test_structure_bfactor_export.py -q
RESOFLOW_UPDATE_GOLDENS=1 uv run pytest tests/test_structure_export_golden.py   # only if intended
```

---

# Traps

| Trap | Why it bites |
|---|---|
| Trusting `pymol -cq` exit code | It returns 0 for script errors — parse the log |
| Using a palette *name* in ChimeraX | Triggers a network fetch; the export then fails offline |
| Emitting absolute host paths | The bundle must be runnable from any directory |
| Writing 0–255 RGB into `set_color` | Resolves to white |
| Forgetting to regenerate goldens | The diff test fails on the next run (good) — but review it, never blind-accept |
| Changing the colour range logic here | It belongs in `colors.py`, mirrored from the frontend resolver |

---

# Done when

- [ ] Golden diffs are intentional and reviewed
- [ ] PyMOL smoke test clean (and ChimeraX where installed)
- [ ] A generated script runs from a fresh unzip (relative paths only)
- [ ] No new `;` in PyMOL comments, no tab-separated defattr regressions
