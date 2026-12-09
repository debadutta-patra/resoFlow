---
name: add-experiment-module
description: |
  End-to-end procedure for supporting a new ChemEx experiment type or resoFlow-specific ChemEx plugin.
  Use when adding a new experiment module (e.g., new CEST/CPMG/Relaxation variant) that requires
  backend registration, frontend plugin, module selectors, and parity tests.
  Worked example: `cpmg_15n_rc` (implemented in resoflow/chemex_plugins/cpmg_15n_rc.py).
---

# When to use / when not to

**Use for:**
- Adding a new ChemEx experiment type that needs resoFlow integration
- Creating a resoFlow-specific ChemEx plugin (custom experiment)
- Registering a new module in the experiment registry

**Do not use for:**
- Frontend-only UI changes to existing experiment modules (use `ui-change-review`)
- Method TOML changes (use `method-toml-change`)
- Parser/bundle changes (use `chemex-output-parser-change`)

---

# Before you start

Read in order (using `cpmg_15n_rc` as the worked example):

1. **Backend plugin**: `resoflow/chemex_plugins/cpmg_15n_rc.py`
2. **Plugin registration**: `resoflow/chemex_api/plugins.py` → `ensure_registered()`
3. **Experiment registry**: `backend/app/services/fitting/chemex_registry.py` → `MODULE_METADATA`, `get_chemex_module_registry()`
4. **Router**: `backend/app/routers/experiments.py` — serves module list
5. **Frontend plugin**: `frontend/src/plugins/cpmgPlugin.tsx` → `ExperimentPlugin` interface
6. **Module selector**: `frontend/src/components/cpmg/CpmgModuleSelector.tsx`
7. **Backend parity test**: `backend/tests/chemex_api/test_cpmg_15n_rc_parity.py`
8. **ChemEx version guard**: `resoflow/chemex_api/compat.py`, `backend/tests/chemex_api/test_version_guard.py`
9. **Pinned ChemEx version**: `backend/pyproject.toml` → `chemex==2026.9.2`

---

# Steps

## 1. Implement the ChemEx plugin (backend)

Create `resoflow/chemex_plugins/<module_name>.py` following the ChemEx 2026.9 `experiment_types` API:

```python
# Minimal structure (see cpmg_15n_rc.py)
from chemex.experiments.experiment_types import cpmg_type, register_experiment_type
from chemex.configuration.base import ExperimentConfiguration, ToBeFitted
# ... imports ...

EXPERIMENT_NAME = "your_module_name"

class YourSettings(CPMGSettingsEvenNcycs):  # or CestSettings, RelaxationSettings
    name: Literal["your_module_name"]
    # ... fields with Field(description=...) ...

class YourConfig(ExperimentConfiguration[YourSettings, YourConditions, YourDataSettings]):
    @property
    def to_be_fitted(self) -> ToBeFitted:
        return ToBeFitted(rates=[...], model_free=[...])

def build_spectrometer(config, spin_system):
    # ... spectrometer setup ...

class YourSequence:
    def calculate(self, spectrometer, data):
        # ... return intensity array ...

def create_profile_calculation(config, spin_system):
    return ProfileCalculation(spectrometer=build_spectrometer(...), pulse_sequence=YourSequence(config.experiment))

EXPERIMENT_TYPE = cpmg_type(name=EXPERIMENT_NAME, config_type=YourConfig)(create_profile_calculation)

def register():
    register_experiment_type(EXPERIMENT_TYPE)
```

## 2. Register the plugin

In `resoflow/chemex_api/plugins.py`, add to `ensure_registered()`:
```python
from resoflow.chemex_plugins import your_module_name
your_module_name.register()
```

## 3. Add module metadata in the registry

In `backend/app/services/fitting/chemex_registry.py`, add to `MODULE_METADATA`:
```python
"your_module_name": {
    "display_name": "Human Readable Name",
    "family": "cpmg",  # or "cest", "relaxation"
    "probe": "15N",
    "observed_nucleus": "15N",
    "xi_ratio": 0.101329118,
    "default_carrier": 117.0,
    "unit_label": "ppm (¹⁵N)",
    "spin_system_format": "two_spin_15n_1h",  # from SPIN_KEY_FORMATS
    "docs_url": "https://chemex.readthedocs.io/en/latest/experiments/your_module_name.html",
    "description": "One-line description.",
    # Optional: "flags": ["antitrosy"], "variants": {...}, "parent_module": "..."
},
```

## 4. Create frontend plugin

Create `frontend/src/plugins/<name>Plugin.tsx`:
```typescript
import { registerExperimentPlugin, type ExperimentPlugin, type ParameterTabCapabilities } from "../lib/experimentPlugin";
// ... imports ...

export const YOUR_PARAMETER_CAPABILITIES: ParameterTabCapabilities = {
  description: "Configure ...",
  createDefaultParameters: createDefaultYourParameterConfig,
  codec: { toToml: configToYourToml, fromToml: yourTomlToConfig, migrate: migrateLegacyYourParameterConfig },
  extraGlobals: [{ key: "dw_ab", label: "Universal Δω (DW_AB)", hint: "..." }],
  zeroDwQuickFix: { value: 2.0 },  // for CPMG
  resync: { buttonLabel: "Re-sync from Peak Fit", ... },
  residueTable: { heading: "...", expectsBPicks: false, ... },
  renderResidueProfile: (row, size) => <YourThumbnail ... />,
  seedFromProfiles: { label: "...", estimate: (profile, ctx) => number | null },
};

export const yourPlugin: ExperimentPlugin = {
  id: "cpmg",  // family id
  displayName: "CPMG Relaxation Dispersion",
  family: "cpmg",
  defaultModule: "your_module_name",
  supportedModules: ["your_module_name", "other_variants"],
  hasDataPrepTab: true,
  dataPrepTabLabel: "Inspect Dispersion",
  endpointFamily: "cpmg",
  parameters: YOUR_PARAMETER_CAPABILITIES,
  getDefaultParameters: () => createDefaultYourParameterConfig(),
  getDefaultMethod: () => createDefaultMethodConfig(),
};

registerExperimentPlugin(yourPlugin);
```

## 5. Add module selector component (if new family or variant)

For CPMG: edit `frontend/src/components/cpmg/CpmgModuleSelector.tsx` → add to `CPMG_MODULE_GROUPS`.
For CEST: edit `frontend/src/components/cest/ModuleSelectorCard.tsx` → add to `CEST_MODULE_GROUPS`.

Include: `id`, `name`, `group`, `probe`, `observedNucleus`, `spinKeyFormat`, `spinKeyExample`, `description`, `docsUrl`, `has0013Variant`, `hasAntiTrosy`, `hasSmallProtein`, `hasDqFlag`, `requiredFields`.

## 6. Write backend parity test

Create `backend/tests/chemex_api/test_<module>_parity.py`:
```python
def test_<module>_registration():
    ensure_registered()
    assert "<module>" in registered_plugins()
    assert "<module>" in registered_experiment_types()
    schema = get_module_schema("<module>")
    assert schema["family"] == "cpmg"
    # ... check fields ...

def test_<module>_simulation_parity(tmp_path):
    ensure_registered()
    # Copy baseline fixture inputs
    # Write fitted.toml from baseline
    # Run resoflow.chemex_api.run_simulation
    # Compare .dat output against baseline (np.testing.assert_allclose)
```

Use `backend/tests/fixtures/baselines/2026.6.1/<module>/` as reference.

## 7. Verify ChemEx version compatibility

The pinned version is in `backend/pyproject.toml`: `chemex==2026.9.2`.

`resoflow/chemex_api/compat.py` verifies:
- Exact version match (`MIN_CHEMEX` = `MAX_CHEMEX` = "2026.9.2")
- Required hooks exist with correct signatures (`verify_hooks()`)

Run: `uv run pytest backend/tests/chemex_api/test_version_guard.py -v`

## 8. Add experiment to module list endpoint

The router `backend/app/routers/experiments.py` serves `/api/experiments/modules` from `chemex_registry.get_chemex_module_registry()`. No code change needed if metadata is in `MODULE_METADATA`.

---

# Traps

| Trap | Location | Why it bites |
|------|----------|--------------|
| **Missing `ensure_registered()` call** | `chemex_registry.py:22` | Registry empty at runtime; endpoints return 404 |
| **Spin system format mismatch** | `chemex_registry.py:74-117` | Frontend `SpinSystemKey` won't match backend keys |
| **Missing `zeroDwQuickFix` for CPMG** | `experimentPlugin.ts:71` | DW_AB=0 has zero gradient; UI won't offer quick fix |
| **Wrong `endpointFamily`** | `cpmgPlugin.tsx:83` | Frontend calls wrong API routes (`/cest/` vs `/cpmg/`) |
| **Forgot `registerExperimentPlugin`** | plugin file end | Plugin not in registry; module selector empty |
| **Baseline fixture uses old ChemEx** | `test_cpmg_15n_rc_parity.py:44` | Must use `2026.6.1` baselines for parity, not 2026.9 |

---

# Done when

```bash
# Backend registration & parity
uv run pytest backend/tests/chemex_api/test_<module>_parity.py -v
uv run pytest backend/tests/chemex_api/test_version_guard.py -v
uv run pytest backend/tests/test_chemex_registry.py -v

# Frontend plugin loads
cd frontend && npm run test -- --run src/plugins/<name>Plugin.tsx

# Full stack smoke test
./dev.sh
# Create analysis with new module; verify Setup / Parameters / Results tabs work
```

---

# References

- `CLAUDE.md` → Invariants: `ExperimentPlugin` registration, TOML contract
- `docs/plans/chemex-2026.9-library.md` — ChemEx 2026.9 integration plan
- `resoflow/chemex_plugins/cpmg_15n_rc.py` — worked example
- `frontend/src/lib/experimentPlugin.ts` — plugin interface
- `backend/app/services/fitting/chemex_registry.py` — metadata registry
