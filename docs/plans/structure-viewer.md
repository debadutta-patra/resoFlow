# Structure Viewer with PyMOL / ChimeraX Export

**Branch:** `feat/structure-viewer` · **resoFlow:** current `main` · **Date:** 2026-12-09  
**Status:** draft for review. Decisions in §7 marked "needs the user's call" where it is a scientific choice.

---

## 0. Executive Summary

Add a **Structure** page to resoFlow with:
- Structure file management (upload/fetch/save)
- Analysis+step+metric selection with full metric catalogue
- NMR↔structure residue mapping with auto-offset
- Mol*-based putty viewer with linked bar chart + table
- Publication-ready PyMOL / ChimeraX / CSV / PNG export
- Feature-flagged rollout

---

## 1. Findings (verified in code, with file:line references)

### 1.1 Analysis types and results storage

| Type (DB value) | Display label | Results location | Key result fields |
|-----------------|---------------|------------------|-------------------|
| `15N-CEST` / `CEST` | 15N-CEST | `<proj>/cest_fitting/<uuid>/Output` | `summary.json` → `residues[key].parameters` (flat), `steps[STEP].residues[key].parameters[section]` |
| `CPMG` | CPMG | `<proj>/cpmg_fitting/<uuid>/Output` | same CEST schema; multi-step groups under `STEP2/Groups/*/` |
| `EXCHANGE` | Exchange | `<proj>/exchange_fitting/<uuid>/Output` | same CEST schema |
| `R1` / `R2` | R1 / R2 | `<proj>/r1_fitting/<uuid>/results.json` | `peak_results[]` with `assignment, res_num, res_name, rate, rate_err, redchi` |
| `hetNOE` | hetNOE | `<proj>/hetnoe_fitting/<uuid>/results.json` | `peak_results[]` with `rate` = ratio, `rate_err` |
| `SDM` | Spectral Density | `<proj>/sdm_fitting/<uuid>/results.json` | `residues[]` with `j0, j_wn, j_h, tau_c, r1, r2, noe, sigma, rex` + errors |

**Verified:**
- `Analysis.analysis_type` values in `backend/app/models.py:166` (case-insensitive comparison used throughout).
- `_get_analysis_run_dir()` in `backend/app/routers/analysis.py:48-66` maps type → folder.
- Results bundle ingestion in `backend/app/services/results_bundle/ingest.py` writes `summary.json` with `step_order`, `primary_step`, `is_multi_step`, `fit_mode` (global/individual), `global` dict, `residues` dict, and per-step `steps[STEP].residues[key].parameters`.
- `StepResidueModel` (`backend/app/services/fitting/chemex_output/models.py:362-389`) holds typed `UncertaintyValue` fields: `dw_ab, kex_ab, pb, kab, kba, tau_b, r1_a, r2_a, r2_b, cs_a, cs_b` + generic `parameters: dict[str, UncertaintyValue]` where section keys look like `"R2_A, B0->800.0MHZ"`.
- Relaxation results in `backend/app/services/fitting/relaxation_tasks.py:626-634` → `peak_results` array.
- SDM results in `backend/app/services/sdm/schemas.py:199-235` → `SpectralDensityResidueOut`.

### 1.2 Global vs per-residue vs fixed parameters

- **Global parameters** (kex, pB, τc_A) live in `StepResult.globals` (`backend/app/services/fitting/chemex_output/models.py:403`) and are copied onto every residue by the parser fallback (`backend/app/services/fitting/chemex_output/parser.py` "Fallback to global parameters" block).
- **Fixed in later steps**: STEP2 `fixed.toml` shows `KEX_AB = 381.7 # (fixed)` copied from STEP1 global (`backend/tests/fixtures/baselines/2026.6.1/cpmg_15n_ip/output/STEP2/Groups/1_1N/Parameters/fixed.toml:2`).
- **Individual fit mode** (`fit_mode == "individual"`) parsed only by legacy `_parse_chemex_output` in `cest_tasks.py:530` and `chemex_parser.py`; produces genuinely per-residue kex under `Output/<residue>/`. The bundle ingest (`ingest.py:251`) sets `fit_mode: "global"` always; individual fits need a separate code path.
- **Derived kinetics** (kAB, kBA, τB) are computed from global kex/pB and written into `StepResult.kab/kba/tau_b` and per-residue `StepResidueModel.kab/kba/tau_b` (`models.py:404-407, 383-386`).

### 1.3 Residue keys and sequence mapping

- `SpinSystemKey` (`backend/app/services/fitting/spin_system.py:17-97`, `frontend/src/lib/spinSystem.ts:21-128`) parses keys like `G13N-HN`, `13N`, `L3CD1-HD1` → `res_num`, `symbol`, `spins[]`.
- `matches()` compares `res_num` and (if both present) `symbol`.
- Project sequence in `Project.protein_sequence` (`models.py:32`). Residue number = index + 1 + `sequence_offset` (stored in `Project.settings.sequence_offset`, `project_settings.py:52`).
- Frontend reads settings via `useProjectSettings` hook (`frontend/src/hooks/useProjectSettings.ts:56-112`).

### 1.4 Project files and path handling

- Project root: `Project.local_directory_path` (`models.py:31`).
- Structure files could go in `<project>/structures/` (new convention).
- `fs.py` guards with `_allowed_roots()` (`fs.py:59-91`) and `SENSITIVE_PATTERNS` (`fs.py:24-51`).
- `path_utils.py` handles container↔host mapping (`to_container_path`, `to_host_path`, `find_existing_path`).

### 1.5 API patterns and access control

- Routers registered in `main.py:31-48`.
- Ownership via `get_project` / `get_analysis` in `deps.py:5-52`.
- ETag + 304 for bundle endpoints (`analysis.py:388-541`).
- No re-parse on GET enforced by test `test_no_reparse_on_get.py`.

### 1.6 Frontend architecture

- Routes in `App.tsx:45-100`. New page would be `/projects/:projectUuid/structure`.
- Project navbar in `ProjectNavbar.tsx` — add "Structure" tab.
- Plotly wrapper `Plot.tsx` with theme-aware colours.
- State = React Context only (Auth/Runs/Theme); HTTP via `services/api.ts`.
- Component naming: `PascalCase.tsx`, colocated `*.test.tsx`.

### 1.7 Export & reporting infrastructure

- ZIP export in `backend/app/services/export/zip_export.py` (streaming, deterministic, manifest).
- PDF report via `backend/app/services/reporting/report_generator.py` → WeasyPrint.
- Artifact caching in `backend/app/services/results_bundle/artifacts.py`.

### 1.8 Corrections to the task brief

| Brief statement | Actuality |
|-----------------|-----------|
| "SDM analysis type in models.py" | Not in `models.py:166` comment but used in `sdm.py:65` and `analysis.py:58, 1250`. |
| "Individual fits parsed only by legacy parser" | Confirmed; bundle ingest does not yet surface individual-fit per-residue kex. |
| "Results at `<project>/{cest,cpmg}_fitting/<uuid>/Output`" | Correct, plus `exchange_fitting`, `sdm_fitting`, `r1_fitting`, etc. |
| "Uncertainty precedence GRID→RESAMPLED→COVARIANCE→NONE" | Implemented in `backend/app/services/reporting/uncertainty.py` (`UncertaintyResolver`). |
| "Mol* headless with custom SizeTheme/ColorTheme" | Feasible; NGL is lighter alternative (see §5). |

---

## 2. Architecture

### 2.1 Backend endpoints (new router: `backend/app/routers/structure.py`)

| Method | Path | Purpose | Request / Response |
|--------|------|---------|-------------------|
| `GET` | `/api/projects/{project_uuid}/structure/files` | List structure files in project | `StructureFileListResponse { files: StructureFileInfo[] }` |
| `POST` | `/api/projects/{project_uuid}/structure/files` | Upload PDB/mmCIF | `UploadFileRequest { file: UploadFile }` → `StructureFileInfo` |
| `POST` | `/api/projects/{project_uuid}/structure/files/fetch` | Fetch by PDB ID (RCSB) or UniProt ID (AlphaFold DB) | `FetchStructureRequest { source: "rcsb"\|"alphafold", id: string }` → `StructureFileInfo` |
| `DELETE` | `/api/projects/{project_uuid}/structure/files/{filename}` | Delete structure file | `204` |
| `GET` | `/api/projects/{project_uuid}/structure/sources` | List completed analyses + steps for this project | `StructureSourcesResponse { sources: StructureSourceInfo[] }` |
| `GET` | `/api/projects/{project_uuid}/structure/metrics` | Get available metrics for a source analysis+step | `MetricsRequest { analysis_uuid, step }` → `MetricsResponse { metrics: MetricInfo[] }` |
| `GET` | `/api/projects/{project_uuid}/structure/mapping` | Get per-residue metric values + mapping info | `MappingRequest { analysis_uuid, step, metric_key, chain, offset, all_chains }` → `MappingResponse { residues: MappedResidue[], match_report: MatchReport }` |
| `POST` | `/api/projects/{project_uuid}/structure/auto-offset` | Auto-detect offset by residue-type matching | `AutoOffsetRequest { analysis_uuid, step, chain, sequence }` → `AutoOffsetResponse { offset, matches, total, report }` |
| `GET` | `/api/projects/{project_uuid}/structure/export/pymol` | Generate PyMOL script | `ExportRequest { analysis_uuid, step, metric_key, chain, offset, scale, range, palette, structure_file }` → `FileResponse (.pml)` |
| `GET` | `/api/projects/{project_uuid}/structure/export/chimerax` | Generate ChimeraX `.defattr` + `.cxc` (ZIP) | same params → `FileResponse (.zip)` |
| `GET` | `/api/projects/{project_uuid}/structure/export/csv` | CSV mapping table | same params → `FileResponse (.csv)` |
| `GET` | `/api/projects/{project_uuid}/structure/export/png` | PNG snapshot of viewer | same params → `FileResponse (.png)` |
| `GET` | `/api/projects/{project_uuid}/structure/settings` | Get saved viewer state | `ViewerSettingsResponse` |
| `PATCH` | `/api/projects/{project_uuid}/structure/settings` | Save viewer state (file, source, metric, chain, offset, scale, palette, etc.) | `ViewerSettingsUpdate` → `ViewerSettingsResponse` |

**Request/Response schemas** (Pydantic, in `backend/app/schemas.py` additions):

```python
class StructureFileInfo(BaseModel):
    filename: str
    path: str                    # relative to project root
    format: Literal["pdb", "cif", "mmcif", "bcif"]
    size: int
    uploaded_at: str
    source: Literal["upload", "rcsb", "alphafold"]
    source_id: Optional[str]     # PDB ID or UniProt ID

class StructureSourceInfo(BaseModel):
    analysis_uuid: str
    name: str
    analysis_type: str
    status: str
    steps: List[StepInfo]        # [{name: "STEP1", is_primary: bool, residue_count: int}, ...]
    fit_mode: str                # "global" | "individual"

class StepInfo(BaseModel):
    name: str
    is_primary: bool
    residue_count: int

class MetricInfo(BaseModel):
    key: str                     # internal key, e.g. "dw_ab", "kex_ab", "r2_a_800"
    label: str                   # human label, e.g. "Δω_AB (ppm)", "kex (s⁻¹)", "R₂ᴬ @ 800 MHz"
    unit: str
    scope: Literal["per_residue", "global_shared", "fixed"]
    signed: bool                 # true for Δω (CEST), false for kex, pB, rates
    sign_defined: bool           # true for CEST Δω, false for CPMG Δω
    is_default: bool             # one per analysis type
    step_specific: bool          # true for R2_A per B0 field

class MappedResidue(BaseModel):
    nmr_key: str                 # e.g. "13N", "G13N-HN"
    nmr_res_num: int
    nmr_symbol: Optional[str]
    chain: str
    struct_res_num: int
    struct_ins_code: Optional[str]
    struct_res_name: str         # 3-letter from structure
    nmr_res_name: Optional[str]  # 1-letter from sequence (if project has sequence)
    value: Optional[float]
    error: Optional[float]
    has_data: bool
    scope: Literal["per_residue", "global_shared", "fixed"]
    probe: str                   # e.g. "N", "HN", "CD1-HD1" (for multi-probe residues)

class MatchReport(BaseModel):
    total_nmr: int
    total_struct: int
    matched: int
    type_matches: int            # residues where 1-letter type matches
    offset_used: int
    chain: str
    all_chains: bool
    unmatched_nmr: List[str]
    unmatched_struct: List[int]

class ViewerSettings(BaseModel):
    structure_file: Optional[str]
    analysis_uuid: Optional[str]
    step: Optional[str]
    metric_key: Optional[str]
    chain: str = "A"
    offset: int = 0
    all_chains: bool = False
    scale: Literal["linear", "log", "rank"] = "linear"
    range_mode: Literal["auto", "manual"] = "auto"
    manual_min: Optional[float] = None
    manual_max: Optional[float] = None
    palette: str = "viridis"
    no_data_style: Literal["thin_grey", "hidden"] = "thin_grey"
    use_abs_for_thickness: bool = True
    color_by_signed_value: bool = True   # when sign is known (CEST)
```

### 2.2 Frontend components and routes

| File | Purpose |
|------|---------|
| `frontend/src/pages/StructureViewer.tsx` | Main page (route `/projects/:projectUuid/structure`) |
| `frontend/src/components/structure/StructureViewer.tsx` | Orchestrator: file picker, source picker, metric picker, mapping controls |
| `frontend/src/components/structure/Structure3D.tsx` | Mol* / NGL viewer wrapper (lazy-loaded) |
| `frontend/src/components/structure/MetricBarChart.tsx` | Plotly bar chart along sequence (linked hover/click) |
| `frontend/src/components/structure/ResidueTable.tsx` | Sortable/filterable table (linked hover/click) |
| `frontend/src/components/structure/MappingControls.tsx` | Chain, offset, auto-offset, all-chains toggles |
| `frontend/src/components/structure/ExportMenu.tsx` | PyMOL, ChimeraX, CSV, PNG download buttons |
| `frontend/src/lib/structureViewer.ts` | Pure logic: metric catalogue, mapping algorithm, export script generators |
| `frontend/src/lib/structureExport.ts` | PyMOL / ChimeraX script builders (also used by backend for parity) |
| `frontend/src/hooks/useStructureViewer.ts` | Viewer state (synced with backend `/settings`) |

**Route addition in `App.tsx`:**
```tsx
<Route path="/projects/:projectUuid/structure" element={
  <ProtectedRoute><Layout><StructureViewerPage /></Layout></ProtectedRoute>
} />
```

**Navbar addition in `ProjectNavbar.tsx`:** new "Structure" tab next to "Analysis".

### 2.3 Data flow

```
User selects analysis + step + metric
        │
        ▼
GET /structure/mapping → backend reads bundle (store.get_residue / store.get_summary)
        │
        ├─▶ Residue keys from bundle (SpinSystemKey.parse)
        ├─▶ Project protein_sequence + sequence_offset → expected residue numbers
        ├─▶ Structure file parsed (BioPython / mmcif) → chain + auth_seq_id + res_name
        ├─▶ Mapping: NMR res_num + offset ↔ structure auth_seq_id (per chain)
        │     Auto-offset: slide offset to maximise 1-letter type matches
        └─▶ Metric value lookup:
              - Exchange: step.residues[key].parameters[section].value (per B0 for R2/R1)
              - Relaxation: peak_results[].rate
              - SDM: residues[].j0 etc.
        ▼
Returns MappedResidue[] + MatchReport
        │
        ├─▶ Structure3D: putty via SizeTheme/ColorTheme keyed by (chain, auth_seq_id)
        ├─▶ MetricBarChart: x = sequence position, y = value, colour = palette(value)
        └─▶ ResidueTable: rows = MappedResidue, sortable, filterable
```

**No re-parse rule:** mapping endpoint reads from `results_bundle.store` (SQLite + summary.json), never calls `parse_output_tree` or `_parse_chemex_output`.

---

## 3. Metric Catalogue

Every metric that can be mapped, with scope rules and signing.

### 3.1 Exchange analyses (CEST / CPMG / EXCHANGE)

| Key | Label | Unit | Scope | Signed | Sign defined | Default | Notes |
|-----|-------|------|-------|--------|--------------|---------|-------|
| `dw_ab` | Δω_AB | ppm | per_residue | ✅ | CEST: ✅, CPMG: ❌ | ✅ | Primary metric; section `"DW_AB"` |
| `dw_ac` | Δω_AC | ppm | per_residue | ✅ | CEST: ✅ | | 3-state only |
| `kex_ab` | kex_AB | s⁻¹ | per_residue* | ❌ | — | | *global_shared if fit_mode=global & not individual; see §7.1 |
| `pb` | pB | % | per_residue* | ❌ | — | | *global_shared if fit_mode=global |
| `kab` | k_AB | s⁻¹ | per_residue* | ❌ | — | | derived from kex/pB |
| `kba` | k_BA | s⁻¹ | per_residue* | ❌ | — | | derived |
| `tau_b` | τ_B | ms | per_residue* | ❌ | — | | derived |
| `r2_a_<B0>` | R₂ᴬ @ {B0} MHz | s⁻¹ | per_residue | ❌ | — | | section `"R2_A, B0->{B0}MHZ"` |
| `r1_a_<B0>` | R₁ᴬ @ {B0} MHz | s⁻¹ | per_residue | ❌ | — | | section `"R1_A, B0->{B0}MHZ"` |
| `r2_b_<B0>` | R₂ᴮ @ {B0} MHz | s⁻¹ | per_residue | ❌ | — | | if present |
| `cs_a` | CS_A | ppm | per_residue | ❌ | — | | |
| `cs_b` | CS_B | ppm | per_residue | ❌ | — | | |
| `redchi` | red-χ² | — | per_residue | ❌ | — | | `res_model.chi2_red` |

### 3.2 Relaxation analyses (R1 / R2 / hetNOE)

| Key | Label | Unit | Scope | Signed | Default |
|-----|-------|------|-------|--------|---------|
| `rate` | R₁ / R₂ / hetNOE | s⁻¹ (ratio for NOE) | per_residue | ❌ | ✅ |

### 3.3 Spectral Density Mapping (SDM)

| Key | Label | Unit | Scope | Signed | Default |
|-----|-------|------|-------|--------|---------|
| `j0` | J(0) | ns·rad⁻¹ | per_residue | ❌ | ✅ |
| `j_wn` | J(ω_N) | ns·rad⁻¹ | per_residue | ❌ | |
| `j_h` | J(0.87ω_H) | ns·rad⁻¹ | per_residue | ❌ | |
| `tau_c` | τ_c | ns | per_residue | ❌ | |
| `r1` | R₁ | s⁻¹ | per_residue | ❌ | |
| `r2` | R₂ | s⁻¹ | per_residue | ❌ | |
| `noe` | hetNOE | ratio | per_residue | ❌ | |
| `sigma` | σ_NH | s⁻¹ | per_residue | ❌ | |
| `rex` | R_ex | s⁻¹ | per_residue | ❌ | (only if Rex correction enabled) |

**Scope classification logic (backend):**
- `per_residue`: value comes from `step.residues[key].parameters[section]` or `peak_results` or SDM residue row.
- `global_shared`: `fit_mode == "global"` AND parameter is in `step.globals` (kex, pB, τc_A) AND not overridden per-residue in that step.
- `fixed`: `UncertaintyValue.is_fixed == true` in the step (e.g. kex fixed in STEP2).

---

## 4. Residue Mapping

### 4.1 Chain and offset handling

- **Chain selector:** dropdown of chains present in structure file (`auth_asym_id`). Default "A".
- **All chains (homo-oligomers):** when enabled, map NMR residue numbers to *every* chain with the same offset. Structure residues = NMR residue + offset for each selected chain.
- **Offset:** integer (can be negative). NMR residue `n` → structure residue `n + offset`.
- **Insertion codes:** structure residues have `auth_seq_id` (int) + `pdb_ins_code` (str). Mapping matches on `auth_seq_id` only; insertion code carried through to export scripts.

### 4.2 Auto-offset algorithm

```
Input: NMR residue keys (from analysis), structure residues (from PDB/mmCIF), project protein_sequence (1-letter), chain(s).
For each candidate offset in [-100, +100]:
    matches = 0
    For each NMR key:
        expected_struct_res = nmr_res_num + offset
        Find structure residue(s) with auth_seq_id == expected_struct_res in selected chain(s)
        If found and project_sequence[nmr_res_num - 1] == structure_res_1letter:
            matches += 1
    Record (offset, matches)
Pick offset with maximum matches (tie-break: smallest |offset|).
Return offset, matches, total NMR, type_match_percentage.
```

**Implementation:** `frontend/lib/structureViewer.ts` (pure) + backend `/auto-offset` endpoint (for server-side with BioPython). Frontend can do it client-side for small structures; backend for large.

### 4.3 Match report (returned with mapping)

```json
{
  "total_nmr": 156,
  "total_struct": 160,
  "matched": 152,
  "type_matches": 148,
  "offset_used": 3,
  "chain": "A",
  "all_chains": false,
  "unmatched_nmr": ["157N", "158N", "159N", "160N"],
  "unmatched_struct": [1, 2, 161, 162]
}
```

### 4.4 Multiple probes per residue

Residues can have multiple probes (e.g. `L3CD1-HD1`, `L3CD2-HD2`, backbone `3N`). Mapping groups by `res_num`. 

**Decision (§7.2):** take the probe with largest `|value|` for putty thickness; bar chart shows all probes as grouped bars; table has one row per probe. User can filter by probe.

---

## 5. Viewer Implementation

### 5.1 Library choice: Mol* (molstar) v5.x

| Criterion | Mol* | NGL |
|-----------|------|-----|
| Bundle size (gz) | ~2.1 MB | ~1.3 MB |
| Putty support | Native `SizeTheme` + `ColorTheme` providers | `radiusType: 'data'` + custom shader |
| Headless mode | `PluginContext` + `DefaultPluginSpec` (no React UI) | `Stage` without DOM |
| Maintenance | Active (PDBe, RCSB) | Active but smaller team |
| React 19 compat | Requires careful SSR avoidance; use dynamic `import()` | Easier (no React deps) |
| Quality | Publication-grade | Good |
| Colour ramps | Built-in viridis, plasma, etc. | Custom only |

**Recommendation:** **Mol***. Use headless (`createPlugin` with `DefaultPluginSpec`, no `Viewport` React component). Putty via custom `StructureRepresentationProvider` with `SizeTheme`/`ColorTheme` keyed by `(auth_asym_id, auth_seq_id)`. Load only when Structure page opens (dynamic `import('molstar')` in `Structure3D.tsx`).

**Lazy loading:**
```tsx
const MolStarViewer = lazy(() => import('./MolStarViewer').then(m => ({ default: m.MolStarViewer })));
<Suspense fallback={<ViewerSkeleton />}>
  <MolStarViewer structureFile={...} puttyData={...} />
</Suspense>
```

### 5.2 Putty implementation (Mol*)

- **Thickness:** `SizeTheme` provider. For each residue with data, `size = min_radius + (max_radius - min_radius) * normalized_value`. No-data residues get `min_radius * 0.1` (thin) or 0 (hidden).
- **Colour:** `ColorTheme` provider. Map normalized value → palette (viridis, plasma, cividis, or diverging for signed Δω). No-data → grey.
- **Scale:** linear / log / rank. Log uses `log10(|value|)` normalized. Rank uses percentile.
- **Range:** auto (min/max of data) or manual.
- **Palette sync:** same palette instance used for viewer, bar chart, table, and export scripts.

### 5.3 Linked views (hover/click sync)

Shared state in `StructureViewer` orchestrator:
```tsx
const [highlightedResidue, setHighlightedResidue] = useState<MappedResidue | null>(null);
const [selectedResidue, setSelectedResidue] = useState<MappedResidue | null>(null);
```
- **Hover** in any view → `setHighlightedResidue` → viewer shows tooltip / highlights residue; bar chart highlights bar; table scrolls to row.
- **Click** → `setSelectedResidue` → viewer centers on residue (Mol* `camera.focus`); bar chart pins selection; table selects row.
- **Keyboard** (←/→) steps through residues in sequence order.

### 5.4 PNG snapshot

Mol* headless can render to offscreen canvas (`plugin.canvas3d.renderSnapshot()`). Backend endpoint `/export/png` calls the same logic via a Node service or uses `playwright` to render the viewer page headless. **Simpler:** frontend "Download PNG" button calls `viewerRef.current.exportImage()` and triggers download.

### 5.5 Structure file parsing

- **Frontend:** `molstar/lib/mol-task/parser` can parse PDB/mmCIF/BCIF in browser (WebAssembly). Use for immediate display.
- **Backend:** `BioPython.PDB` + `BioPython.MMCIF` for mapping and export script generation (authoritative).

---

## 6. PyMOL and ChimeraX Export

### 6.1 Design principle

Export scripts **reproduce the in-app view exactly**: same value range, scale (linear/log), palette, no-data styling. Scripts are **parameterised by the current viewer settings** (metric, scale, range, palette, chain, offset, structure file).

### 6.2 PyMOL script (`.pml`)

**Generation:** backend endpoint `/export/pymol` (or frontend, but backend preferred for reproducibility and report inclusion). 

**Template (checked against PyMOL 2.5+ docs):**

```python
# resoFlow Structure Export
# Analysis: {analysis_name} (UUID: {analysis_uuid})
# Step: {step}
# Metric: {metric_label} ({metric_key}) [{unit}]
# Structure: {structure_file} (chain {chain}, offset {offset})
# Scale: {scale} (range: {min_val:.3f} – {max_val:.3f})
# Palette: {palette}
# No-data style: {no_data_style}
# resoFlow version: {version}
# Date: {date_iso}
# 
# This script loads the structure, writes the metric into the B-factor column,
# flags residues without data in the Q column, and shows cartoon putty coloured by B-factor.

from pymol import cmd
import math

# ---- Load structure ----
cmd.load("{structure_path}", "structure")
cmd.select("polymer", "polymer")
cmd.cartoon("auto", "polymer")

# ---- Prepare data ----
# Metric values per (chain, resi, icode)
data = {
{data_lines}
}

# Residues without data (for greying out)
no_data = {no_data_list}

# ---- Write B-factors and Q column ----
for chain, resi, icode in data:
    val = data[(chain, resi, icode)]
    sel = f"/{chain}/{resi}/" + (f"{icode}/" if icode else "")
    # B-factor = value (or log10|value| for log scale)
    bval = {bval_expr}
    cmd.alter(sel, f"b={bval}")
    # Q = 1 for data, 0 for no-data (used for selection)
    cmd.alter(sel, "q=1.0")

for chain, resi, icode in no_data:
    sel = f"/{chain}/{resi}/" + (f"{icode}/" if icode else "")
    cmd.alter(sel, "b=0.0")
    cmd.alter(sel, "q=0.0")

# ---- Putty settings ----
cmd.set("cartoon_putty", "on")
cmd.set("cartoon_putty_transform", {putty_transform})  # 0=linear, 1=nonlinear, 2=...
cmd.set("cartoon_putty_scale_min", {min_radius})
cmd.set("cartoon_putty_scale_max", {max_radius})
cmd.set("cartoon_putty_range", {range_val})  # 0=auto, else B-factor range

# ---- Colour by B-factor ----
# Viridis ramp (PyMOL has no built-in viridis; define explicitly)
{pymol_color_ramp}
cmd.spectrum("b", "{palette_name}", "polymer and q>0", minimum={min_val}, maximum={max_val})

# ---- No-data styling ----
cmd.color("grey70", "polymer and q=0")
cmd.set("cartoon_putty_radius", {no_data_radius}, "polymer and q=0")

# ---- View ----
cmd.orient("polymer")
cmd.bg_color("white")
```

**Key PyMOL settings (verified from wiki):**
- `cartoon_putty_transform`: 0 = linear (default), 1 = mean, 2 = dynamic, 3 = absolute. **Use 0 for linear thickness matching app.**
- `cartoon_putty_scale_min` / `cartoon_putty_scale_max`: min/max radius in Å.
- `cartoon_putty_range`: if >0, B-factor range for scaling; if 0 (default), uses min/max B in selection.
- `spectrum`: `cmd.spectrum("b", palette, selection, minimum, maximum)`. Palette can be `"rainbow"`, `"blue_red"`, etc. For viridis, define a custom ramp via `cmd.set_color` + `cmd.ramp_new`.

**Log scale handling:** If app uses log scale, write `log10(abs(value))` into B-factor and note in header comment. Thickness still linear in B-factor.

**Signed Δω:** Thickness always `|value|`. Colour: if `color_by_signed_value` and sign defined (CEST), use diverging palette (blue-white-red) with `minimum=-max_abs`, `maximum=+max_abs`. If sign not defined (CPMG), use sequential palette on `|value|`.

**No-data:** `q=0` selection → grey colour + thin radius (`cartoon_putty_radius` ~ 0.1 Å).

### 6.3 ChimeraX export

Two files: `.defattr` (attribute definition) + `.cxc` (command script). Delivered as ZIP.

**`.defattr` format (ChimeraX User Guide: `defattr`):**

```
attribute: resoFlow_metric
recipient: residues
match mode: 1-to-1
# chain:auth_seq_id:insertion_code  value
/A:13:  2.45
/A:14:  1.87
/A:15:  3.12
...
```

**`.cxc` script:**

```cxc
# resoFlow ChimeraX Export
# Analysis: {analysis_name} (UUID: {analysis_uuid})
# Step: {step}
# Metric: {metric_label} ({metric_key}) [{unit}]
# Structure: {structure_file} (chain {chain}, offset {offset})
# Scale: {scale} (range: {min_val:.3f} – {max_val:.3f})
# Palette: {palette}
# No-data style: {no_data_style}
# resoFlow version: {version}
# Date: {date_iso}

open "{structure_path}"
defattr "{defattr_path}"
# Worm/putty representation
worm #{1} radius resoFlow_metric \
    minRadius {min_radius} maxRadius {max_radius} \
    colorByAttribute resoFlow_metric palette {palette} \
    minColorValue {min_val} maxColorValue {max_val} \
    noValueRadius {no_data_radius} noValueColor grey
# For signed Δω with diverging palette:
# colorByAttribute resoFlow_metric palette "blue white red" \
#     minColorValue {-max_abs} maxColorValue {+max_abs} \
#     midColorValue 0
```

**ChimeraX palette names:** `"viridis"`, `"plasma"`, `"cividis"`, `"blue white red"` (diverging). Verified in ChimeraX 1.6+ User Guide.

**Log scale:** Write `log10(abs(value))` into attribute; note in header.

### 6.4 CSV mapping export

Columns: `nmr_key, nmr_res_num, nmr_symbol, chain, struct_res_num, struct_ins_code, struct_res_name, nmr_res_name, value, error, has_data, scope, probe`

### 6.5 Where to generate scripts

**Recommendation: Backend.** Reasons:
- Reproducible, testable in pytest (contract tests for script format).
- Can be included in ZIP export (`zip_export.py`) and PDF reports.
- Works for structures fetched server-side (RCSB/AlphaFold) without browser download/upload round-trip.
- Frontend can still offer "Download" buttons that call the backend endpoints.

**Implementation:** New module `backend/app/services/structure/export_scripts.py` with functions `build_pymol_script()`, `build_chimerax_files()`, `build_csv()`. Shared with frontend via a `/export` endpoint that returns the script content.

---

## 7. Decisions (recommendation + reasoning)

| # | Decision | Recommendation | Reasoning |
|---|----------|----------------|-----------|
| 1 | **Global & fixed metrics** | Show but **dim/grey** in metric picker; tooltip explains "global (same value for all residues)" or "fixed in this step". Do not hide. | Scientists need to know kex/pB are global; hiding loses information. Dimmed visual + tooltip is honest. |
| 2 | **Multiple probes per residue** | **Largest \|value\|** for putty thickness; **grouped bars** in bar chart (one per probe); **one row per probe** in table with probe filter. | Preserves information; user can inspect individual probes. |
| 3 | **Signed Δω colour** | **Diverging palette (blue-white-red) when sign known (CEST)**; **sequential (viridis) on \|value\| when sign unknown (CPMG)**. Toggle in UI. | CEST determines sign; CPMG does not. Diverging shows direction of shift. |
| 4 | **Residues without data** | **Thin grey putty** (radius 10% of min) by default; **hidden** as option. | Thin grey preserves chain continuity; hidden declutters. |
| 5 | **Default metric per analysis type** | CEST/CPMG/EXCHANGE: `dw_ab` (Δω); R1/R2: `rate`; hetNOE: `rate` (ratio); SDM: `j0`. | Most scientifically informative first metric. |
| 6 | **Scaling** | **Linear** default; **log** and **rank** as options. Range: **auto (data min/max)** default; **manual** override. | Linear is most intuitive; log for kex/pB spanning orders of magnitude; rank for outlier-robust view. |
| 7 | **Structure file storage** | **Project folder** `<project>/structures/`; accepted: `.pdb`, `.ent`, `.cif`, `.mmcif`, `.bcif`; **size limit 100 MB** (configurable via env). Database stores only metadata (filename, format, source, source_id). | Keeps files with project; no DB bloat; fs.py already guards project roots. |
| 8 | **Comparing analyses** | **Defer to Phase 2**. MVP: single analysis+step. Phase 2: dual-metric (A vs B) or ΔR between two runs. | MVP scope; comparison is a natural extension. |
| 9 | **Feature flag** | **Yes.** Add `ENABLE_STRUCTURE_VIEWER` in `features.py` (default `false`). Frontend reads via `/api/capabilities`. | Allows staged rollout; hides unfinished UI. |

---

## 8. Phased Task List

### Phase 0: Foundation (backend)

| Task | Files touched | Tests |
|------|---------------|-------|
| 0.1 Add `ENABLE_STRUCTURE_VIEWER` flag | `backend/app/features.py` | `test_features.py` |
| 0.2 Create `structure` router with stub endpoints | `backend/app/routers/structure.py`, `main.py` | `test_structure_api.py` (404s) |
| 0.3 Add Pydantic schemas for all request/response types | `backend/app/schemas.py` | schema validation tests |
| 0.4 Add `structures/` directory handling in `path_utils`/`fs.py` | `backend/app/services/path_utils.py`, `backend/app/routers/fs.py` | `test_fs_security.py` |

### Phase 1: Backend data endpoints

| Task | Files touched | Tests |
|------|---------------|-------|
| 1.1 `GET /structure/files` — list uploaded/fetched structures | `structure.py`, `fs.py` | `test_structure_files_crud.py` |
| 1.2 `POST /structure/files` — upload PDB/mmCIF | `structure.py`, `fs.py` | upload + validation |
| 1.3 `POST /structure/files/fetch` — RCSB/AlphaFold fetch | `structure.py`, new `services/structure/fetch.py` | mock HTTP tests |
| 1.4 `GET /structure/sources` — list completed analyses + steps | `structure.py`, `results_bundle/store.py` | fixture-based |
| 1.5 `GET /structure/metrics` — metric catalogue for analysis+step | `structure.py`, `services/structure/metrics.py` | per analysis type |
| 1.6 `GET /structure/mapping` — core mapping + metric values | `structure.py`, `services/structure/mapping.py` | **contract test** with known fixture |
| 1.7 `POST /structure/auto-offset` — offset detection | `structure.py`, `services/structure/mapping.py` | sequence matching test |
| 1.8 `GET/POST /structure/settings` — viewer state persistence | `structure.py`, `project_settings.py` (extend) | round-trip test |

### Phase 2: Export scripts (backend)

| Task | Files touched | Tests |
|------|---------------|-------|
| 2.1 PyMOL script builder | `services/structure/export_scripts.py` | **contract test**: 3-residue example matches reference `.pml` |
| 2.2 ChimeraX `.defattr` + `.cxc` builder | same | contract test with reference files |
| 2.3 CSV builder | same | CSV schema test |
| 2.4 `GET /export/pymol`, `/export/chimerax`, `/export/csv` | `structure.py` | integration test |
| 2.5 Add structure exports to ZIP export (`zip_export.py`) | `zip_export.py` | ZIP contains scripts |

### Phase 3: Frontend page & viewer

| Task | Files touched | Tests |
|------|---------------|-------|
| 3.1 Route + navbar "Structure" tab | `App.tsx`, `ProjectNavbar.tsx` | Cypress/Vitest route test |
| 3.2 `StructureViewerPage` orchestrator | `pages/StructureViewer.tsx` | component test |
| 3.3 `Structure3D` (Mol* headless, lazy) | `components/structure/Structure3D.tsx`, `MolStarViewer.tsx` | snapshot test (mock Mol*) |
| 3.4 `MetricBarChart` (Plotly, linked) | `components/structure/MetricBarChart.tsx` | hover/click sync test |
| 3.5 `ResidueTable` (linked) | `components/structure/ResidueTable.tsx` | sort/filter/sync test |
| 3.6 `MappingControls` (chain, offset, auto) | `components/structure/MappingControls.tsx` | offset detection test |
| 3.7 `ExportMenu` (PyMOL, ChimeraX, CSV, PNG) | `components/structure/ExportMenu.tsx` | download triggers test |
| 3.8 `useStructureViewer` hook (state + API) | `hooks/useStructureViewer.ts` | state sync test |
| 3.9 Pure logic: metric catalogue, mapping, export builders | `lib/structureViewer.ts`, `lib/structureExport.ts` | **unit tests** (Vitest) |

### Phase 4: Polish & docs

| Task | Files touched | Tests |
|------|---------------|-------|
| 4.1 PNG snapshot (frontend `exportImage()`) | `Structure3D.tsx` | manual |
| 4.2 Auto-offset client-side fallback | `lib/structureViewer.ts` | test with small structure |
| 4.3 Dark/light palette sync | `Plot.tsx`, `MolStarViewer.tsx` | visual regression |
| 4.4 Documentation | `docs/user-guide.md` (new section) | — |
| 4.5 E2E test: upload structure → map → export → verify PyMOL loads | `tests/e2e/structure_viewer.py` | Playwright |

---

## 9. Risks and Open Questions

| Risk | Mitigation |
|------|------------|
| **Mol* bundle size** adds ~2 MB to frontend. | Lazy-load only on Structure page; code-split via `React.lazy`. |
| **BioPython dependency** for backend parsing (PDB/mmCIF). | Add to `pyproject.toml`; already used by `nmrglue` transitively? Verify. |
| **RCSB/AlphaFold fetch** may fail or rate-limit. | Cache fetched files in `<project>/structures/`; retry with backoff; show clear error. |
| **Multi-probe residues** complicate mapping. | Group by `res_num`; UI shows probe selector; default to max `|value|`. |
| **Individual fit mode** not fully surfaced in bundle. | Phase 1: only global-fit metrics. Phase 2: add individual-fit parser path. |
| **PyMOL colour ramp** — no built-in viridis. | Define custom ramp via `set_color` + `ramp_new` in script; test visually. |
| **ChimeraX `defattr` match mode** — insertion codes. | Use `auth_seq_id` + `pdb_ins_code` in attribute spec; test with PDB containing insertions. |
| **No re-parse rule** — mapping must not trigger ChemEx re-parse. | Use `results_bundle.store.get_summary` / `get_residue` only; add test mocking parser to raise. |
| **Large structures** (>50k residues) — browser performance. | Mol* handles large structures; offer "simplified" representation (backbone only) toggle. |
| **Feature flag default off** — users won't discover it. | Add "Experimental" badge in navbar; docs explain how to enable. |

---

## 10. Example Export Outputs (for contract tests)

### 10.1 PyMOL (`.pml`) — 3 residues, one missing, one signed

```python
# resoFlow Structure Export
# Analysis: CPMG Fit (UUID: abc123)
# Step: STEP1
# Metric: Δω_AB (dw_ab) [ppm]
# Structure: 1abc.cif (chain A, offset 3)
# Scale: linear (range: -2.500 – 4.200)
# Palette: blue white red
# No-data style: thin_grey
# resoFlow version: 2026.12
# Date: 2026-12-09T14:30:00Z

from pymol import cmd

cmd.load("1abc.cif", "structure")
cmd.select("polymer", "polymer")
cmd.cartoon("auto", "polymer")

data = {
    ("A", 16, ""):  1.9999,   # 13N (NMR 13) → struct 16
    ("A", 17, ""): -2.3059,   # 14N (NMR 14) → struct 17, negative Δω
    ("A", 18, ""):  3.6295,   # 15N (NMR 15) → struct 18
}
no_data = [("A", 19, "")]     # 16N missing from structure

for chain, resi, icode in data:
    val = data[(chain, resi, icode)]
    sel = f"/{chain}/{resi}/" + (f"{icode}/" if icode else "")
    cmd.alter(sel, f"b={val}")
    cmd.alter(sel, "q=1.0")

for chain, resi, icode in no_data:
    sel = f"/{chain}/{resi}/" + (f"{icode}/" if icode else "")
    cmd.alter(sel, "b=0.0")
    cmd.alter(sel, "q=0.0")

cmd.set("cartoon_putty", "on")
cmd.set("cartoon_putty_transform", 0)
cmd.set("cartoon_putty_scale_min", 0.2)
cmd.set("cartoon_putty_scale_max", 1.5)
cmd.set("cartoon_putty_range", 0)

# Custom viridis-like diverging ramp (blue-white-red)
cmd.set_color("rw_blue",  [0.22, 0.33, 0.78])
cmd.set_color("rw_white", [1.00, 1.00, 1.00])
cmd.set_color("rw_red",   [0.78, 0.22, 0.22])
cmd.ramp_new("rw_ramp", "structure", [(-4.2, "rw_blue"), (0.0, "rw_white"), (4.2, "rw_red")], "rgb")
cmd.spectrum("b", "rw_ramp", "polymer and q>0", minimum=-4.2, maximum=4.2)

cmd.color("grey70", "polymer and q=0")
cmd.set("cartoon_putty_radius", 0.05, "polymer and q=0")

cmd.orient("polymer")
cmd.bg_color("white")
```

### 10.2 ChimeraX `.defattr`

```
attribute: resoFlow_metric
recipient: residues
match mode: 1-to-1
/A:16:  1.9999
/A:17: -2.3059
/A:18:  3.6295
```

### 10.3 ChimeraX `.cxc`

```cxc
# resoFlow ChimeraX Export
# Analysis: CPMG Fit (UUID: abc123)
# Step: STEP1
# Metric: Δω_AB (dw_ab) [ppm]
# Structure: 1abc.cif (chain A, offset 3)
# Scale: linear (range: -4.200 – 4.200)
# Palette: blue white red
# No-data style: thin_grey
# resoFlow version: 2026.12
# Date: 2026-12-09T14:30:00Z

open "1abc.cif"
defattr "resoflow_metric.defattr"
worm #1 radius resoFlow_metric \
    minRadius 0.2 maxRadius 1.5 \
    colorByAttribute resoFlow_metric palette "blue white red" \
    minColorValue -4.2 maxColorValue 4.2 midColorValue 0 \
    noValueRadius 0.05 noValueColor grey
```

### 10.4 CSV

```csv
nmr_key,nmr_res_num,nmr_symbol,chain,struct_res_num,struct_ins_code,struct_res_name,nmr_res_name,value,error,has_data,scope,probe
13N,13,G,A,16,,VAL,G,1.9999,0.0231,True,per_residue,N
14N,14,G,A,17,,THR,G,-2.3059,0.0191,True,per_residue,N
15N,15,G,A,18,,ALA,G,3.6295,0.0362,True,per_residue,N
16N,16,G,A,19,,GLY,G,,,False,per_residue,N
```

---

## 11. Summary

This plan adds a **Structure** page to resoFlow with:
- Structure file management (upload/fetch/save)
- Analysis+step+metric selection with full metric catalogue
- NMR↔structure residue mapping with auto-offset
- Mol*-based putty viewer with linked bar chart + table
- Publication-ready PyMOL / ChimeraX / CSV / PNG export
- Feature-flagged rollout

**Next steps:** Review decisions in §7, then implement Phase 0–1 (backend endpoints) with contract tests for export scripts.

---

**Plan path:** `docs/plans/structure-viewer.md`  
**Branch:** `feat/structure-viewer`