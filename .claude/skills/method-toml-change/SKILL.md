---
name: method-toml-change
description: |
  Procedures for changes to the ChemEx method grammar, method templates, the method editor,
  or method documentation examples.
  Use when modifying: backend/app/services/fitting/method_emitter.py,
  backend/app/services/fitting/method_resolution.py,
  backend/tests/fixtures/method_contract/*.json,
  frontend/src/lib/methodGrammar.ts, methodToml.ts, methodTemplates.ts,
  or any *.contract.test.ts / test_method_*.py files.
---

# When to use / when not to

**Use for:**
- Changes to the method TOML grammar (v1 or v2)
- Adding/removing method fields (ROLES, SEARCH, STATISTICS, INCLUDE/EXCLUDE, ROLES_FROM)
- Changing method templates (`methodTemplates.ts`, `method_emitter.py` defaults)
- Updating documentation examples in `backend/tests/fixtures/method_contract/docs_examples/`
- Changes to method validation/resolution (`method_resolution.py`)

**Do not use for:**
- Parameter TOML changes (parameters.toml uses a different codec)
- Experiment module changes (use `add-experiment-module`)
- Report template changes (use `report-template-change`)

---

# Before you start

Read in order:
1. `CLAUDE.md` → Invariants: TOML is the ChemEx contract, `method_emitter.py` ↔ `lib/methodToml.ts` kept in sync
2. `backend/app/services/fitting/method_emitter.py` — v1 and v2 emitter, parser
3. `frontend/src/lib/methodToml.ts` — frontend codec, v1 migration notes
4. `backend/tests/fixtures/method_contract/emit_cases.json` — shared emitter contract
5. `frontend/src/lib/methodToml.contract.test.ts` — frontend contract tests
6. `backend/tests/test_method_emit_contract.py` — backend contract tests
7. `backend/tests/test_method_docs_examples.py` — docs examples round-trip
8. `frontend/src/lib/docsExamples.contract.test.ts` — frontend docs examples
9. `backend/tests/fixtures/method_contract/docs_examples/` — docs example TOML files
10. `backend/tests/fixtures/method_contract/docs_examples/emitted/` — golden emitted bytes

---

# Source of truth and edit order

**The backend `method_emitter.py` is the source of truth for emission.**
The frontend `methodToml.ts` must emit byte-identical TOML for the same logical config.

**Correct edit order:**
1. **Backend first**: Modify `method_emitter.py` (emission logic, models, parsing)
2. **Update shared fixture**: `backend/tests/fixtures/method_contract/emit_cases.json`
   - Add a new case object with `name`, `config` (camelCase, matching `MethodConfigSchema`), `toml` (expected emission)
3. **Run backend contract tests** to pin the new bytes:
   ```bash
   uv run pytest backend/tests/test_method_emit_contract.py -v
   ```
4. **Frontend**: Modify `methodToml.ts` to match the new emission
5. **Run frontend contract tests** to verify parity:
   ```bash
   cd frontend && npm test -- --run src/lib/methodToml.contract.test.ts
   ```
6. **Docs examples**: If changing grammar, update `docs_examples/*.toml` and their `emitted/*.toml`:
   ```bash
   uv run pytest backend/tests/test_method_docs_examples.py -v
   cd frontend && npm test -- --run src/lib/docsExamples.contract.test.ts
   ```

---

# Contract tests

The shared fixture `emit_cases.json` is the **single source of truth** for emission. Both sides test against it:

- **Backend**: `test_method_emit_contract.py` reads `emit_cases.json` and asserts `emit_method_toml_v2(config) == toml`
- **Frontend**: `methodToml.contract.test.ts` imports the same JSON and asserts `configToToml(config) == toml`

Both also test **parse → emit fixed points** (non-raw cases):
- Backend: `test_parse_emit_fixed_point`
- Frontend: `parse → emit is a fixed point`

And both test **ChemEx reads every emitted case** (non-raw, non-dangling):
- Backend: `test_chemex_reads_every_case` uses `chemex.configuration.methods.read_method_plan`
- Frontend: implicit via shared bytes

---

# Key files and what they control

| File | Controls |
|------|----------|
| `method_emitter.py` | Backend emission (v1/v2), parsing, models (`MethodConfigModel`, `MethodStepModel`, `ParamSettingModel`, `RoleRuleModel`, `StepSearchModel`, `StatisticsModel`, `McmcSettingsModel`) |
| `methodToml.ts` | Frontend emission/parsing, `configToToml`, `tomlToConfig`, `ParseResult` with `unparsed`/`migration` |
| `methodConfig.ts` (frontend) | TypeScript interfaces (`MethodConfig`, `Step`, `ParamSetting`, `RoleRule`, `SearchAxis`, `StatisticsConfig`, `McmcConfig`, `ResamplingConfig`) |
| `methodSteps.ts` (frontend) | `stepRoleActions`, `rolesFromTarget`, `stepDisplayName`, `linkRolesFrom` |
| `methodTemplates.ts` (frontend) | `createDefaultStep`, `createDefaultMethodConfig`, template presets |
| `emit_cases.json` | Shared emission contract (camelCase config → exact TOML bytes) |
| `docs_examples/*.toml` | ChemEx docs page examples; pinned emitted bytes in `docs_examples/emitted/` |
| `test_method_emit_contract.py` | Backend contract tests |
| `methodToml.contract.test.ts` | Frontend contract tests |
| `test_method_docs_examples.py` | Backend docs examples + ChemEx validation |
| `docsExamples.contract.test.ts` | Frontend docs examples round-trip |

---

# Traps

| Trap | File / Test | Why it bites |
|------|-------------|--------------|
| **Frontend emits different bytes than backend** | `emit_cases.json` | Only shared fixture prevents drift; both sides must match exactly |
| **Forgot to update `emit_cases.json`** | `test_method_emit_contract.py:24` | Backend tests pass but frontend diverges (or vice versa) |
| **v1 inequality bounds (`[PB] <= 0.1`)** | `method_emitter.py:554`, `methodToml.ts:490` | v2 has no inequality constraints; dropped with migration note |
| **GRID → SEARCH.GRID migration** | `method_emitter.py:322`, `methodToml.ts:771` | Legacy per-parameter `grid` mode moved to step-level `SEARCH.GRID` |
| **ROLES table order: CONSTRAIN → FIX → FIT** | `method_emitter.py:552-573`, `methodToml.ts:73-90` | Explicit `roleRules` come after; bucket order must not change on re-emit |
| **ROLES_FROM by step id, not name** | `method_emitter.py:589-599`, `methodSteps.ts` | Name-only references keep last known name; id is authoritative |
| **SEED as u64 decimal string** | `method_emitter.py:46-76`, `methodToml.ts:99-102` | JS numbers lose precision > 2^53; always string in JSON/TOML |
| **MCMC `thin`/`walkers`/`workers` dropped in v2** | `method_emitter.py:143`, `methodToml.ts:632` | v2 has no method-local MCMC controls; reported in `unparsed` |
| **Protected targets (TREF)** | `method_emitter.py:632-665` | `reject_protected_targets` raises if FIT/FIX/CONSTRAIN/GRID/DE targets TREF |
| **Compact STATISTICS in step table** | `method_emitter.py:607-701`, `methodToml.ts:128-141` | Only when no SEED/BURN; otherwise expanded subtables |

---

# Done when

```bash
# Backend contract tests (shared fixture)
uv run pytest backend/tests/test_method_emit_contract.py -v

# Frontend contract tests (same fixture)
cd frontend && npm test -- --run src/lib/methodToml.contract.test.ts

# Docs examples (backend + ChemEx validation)
uv run pytest backend/tests/test_method_docs_examples.py -v

# Docs examples (frontend round-trip)
cd frontend && npm test -- --run src/lib/docsExamples.contract.test.ts

# Full method grammar/emission tests
uv run pytest backend/tests/test_method_emitter.py -v
uv run pytest backend/tests/test_method_grammar_contract.py -v
uv run pytest backend/tests/test_method_templates.py -v
uv run pytest backend/tests/test_method_protected_targets.py -v

# Frontend method logic tests
cd frontend && npm test -- --run src/lib/methodToml.test.ts
cd frontend && npm test -- --run src/lib/methodSteps.test.ts
cd frontend && npm test -- --run src/lib/methodTemplates.contract.test.ts
```

---

# Regenerating fixture JSON

The `emit_cases.json` is **hand-edited**, not auto-generated. When adding a new case:

1. Write the camelCase `config` matching `MethodConfigSchema` (see existing cases)
2. Run the backend emitter once to get the TOML:
   ```bash
   cd backend && uv run python -c "
   from app.services.fitting.method_emitter import MethodConfigModel, emit_method_toml_v2
   from app.schemas import MethodConfigSchema
   config = {...}  # your config dict
   print(emit_method_toml_v2(MethodConfigModel(**MethodConfigSchema(**config).model_dump())))
   "
   ```
3. Copy the exact output (including trailing newline) into the `toml` field
4. Add the case to `emit_cases.json`
5. Run contract tests to confirm

---

# References

- `CLAUDE.md` → Invariants: TOML is the ChemEx contract
- `docs/plans/parameters-tab-chemex-2026.09.md` — Parameters tab vs ChemEx 2026.09 semantics
- ChemEx v2 method files: https://gbouvignies.github.io/ChemEx/docs/user_guide/fitting/method_files
