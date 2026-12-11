# Adding an experiment module

An experiment module tells ChemEx how to simulate one pulse sequence. Adding one to resoFlow touches the ChemEx plugin (if ChemEx does not already have it), the backend registry, and a frontend plugin. The coding-agent skill `add-experiment-module` has the same steps with code templates.

`cpmg_15n_rc` is the worked example throughout: `resoflow/chemex_plugins/cpmg_15n_rc.py`.

## 1. Implement the ChemEx plugin

Skip this step if ChemEx already provides the module.

Write a module in `resoflow/chemex_plugins/` that defines the experiment's settings (a Pydantic model of delays, carriers and pulse widths), its configuration, and its propagator, and registers itself with ChemEx's experiment types. Document every setting with its pulse-program name and cite the experiment's paper.

## 2. Register it

Add the plugin to `ensure_registered()` in `resoflow/chemex_api/plugins.py`. Without this, the registry is empty at runtime and the module endpoints return 404.

## 3. Add registry metadata

Add an entry to `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`:

| Key | Meaning |
| --- | --- |
| `display_name`, `description` | Shown in the module selector and the docs |
| `family` | `cest`, `cpmg` or `relaxation` |
| `probe`, `observed_nucleus` | For example `15N` |
| `xi_ratio` | Gyromagnetic ratio of the observed nucleus relative to 1H, for ppm–Hz conversion |
| `default_carrier`, `unit_label`, `sanity_range`, `default_zoom_span` | Plot and validation defaults |
| `max_dw_warn` | Absolute Δϖ (ppm) above which resoFlow warns |
| `spin_system_format` | A key of `SPIN_KEY_FORMATS`; must match the frontend's `SpinSystemKey` |
| `docs_url` | The ChemEx documentation page |
| `flags`, `variants`, `parent_module` | Optional: module options and phase-cycle variants |

`/api/experiments/modules` serves the registry, so no router change is needed. Regenerate the [experiment pages](writing-docs.md#generated-pages) afterwards.

## 4. Add the frontend plugin

For a new family, create `frontend/src/plugins/<name>Plugin.tsx` that implements `ExperimentPlugin` (`frontend/src/lib/experimentPlugin.ts`) and calls `registerExperimentPlugin`. Its `ParameterTabCapabilities` describe everything the shared Parameters tab needs to know: the parameter codec, extra globals, re-sync labels, the residue-table profile renderer, seeding from profiles and the zero-Δϖ quick fix.

For a new module in an existing family, add it to the module groups: `CPMG_MODULE_GROUPS` in `components/cpmg/CpmgModuleSelector.tsx` or `CEST_MODULE_GROUPS` in `components/cest/ModuleSelectorCard.tsx`, with its required fields.

Do not add `if (module === …)` branches to shared components.

## 5. Write the backend builder settings

If the module needs settings the builders do not yet write (for example `taub` or `ncyc_max`), add them to `services/fitting/experiments/cpmg_builder.py` or `cest_builder.py`.

## 6. Test

- A registration test: the module is registered and its schema has the right family.
- A simulation parity test against a ChemEx baseline kept with the test suite, comparing simulated profiles with `np.testing.assert_allclose`.
- The ChemEx version guard: `uv run pytest tests/chemex_api/test_version_guard.py`.

## 7. Smoke test the UI

Create an analysis with the new module and check that Experiments, Parameters, Methods and Results all work.

## Traps

| Trap | Effect |
| --- | --- |
| Plugin not registered | Module missing at runtime, 404 from the module endpoints |
| `spin_system_format` mismatch | Residue keys from the backend do not match the frontend, so picks and values do not line up |
| ChemEx version changed | `compat.py` pins an exact version; a bump needs the hook checks and parity tests rerun |
