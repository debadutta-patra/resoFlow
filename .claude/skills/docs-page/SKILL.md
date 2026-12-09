---
name: docs-page
description: |
  Procedures for writing or updating user documentation for a feature.
  Use when modifying: docs/user-guide.md, docs/plans/*, or adding new documentation pages.
---

# When to use / when not to

**Use for:**
- Adding/updating user-facing documentation in `docs/user-guide.md`
- Writing plan documents in `docs/plans/`
- Documenting new features, workflows, or configuration options

**Do not use for:**
- Code comments or docstrings (those stay in source)
- API reference (generated from OpenAPI if needed)
- CHANGELOG entries (use `release` skill)

---

# Before you start

Read:
1. `docs/user-guide.md` — existing voice, structure, formatting
2. `docs/plans/` — plan document style (if any)
3. Check for docs site config: search for `zensical`, `mkdocs.yml`, `site/`, `docs/_config.yml`
   - **Result:** No docs site config found. Documentation is Markdown only (`docs/user-guide.md`, `docs/plans/`).

---

# Documentation locations

| Content | Location |
|---------|----------|
| User guide | `docs/user-guide.md` |
| Feature plans | `docs/plans/<feature>.md` |
| Reporting design | `docs/reporting/weasyprint-design.md` |
| REPO graph | `docs/REPO_GRAPH.md` |

---

# Writing guidelines

## Voice and style
- **Imperative, present tense**: "Configure the experiment" not "You can configure"
- **Concrete over abstract**: "Set `time_t2 = 0.04`" not "Choose an appropriate delay"
- **Code blocks for commands, paths, TOML**: Use fenced blocks with language hint
- **Bold for UI elements**: "Click **Run Analysis**" not "Click Run Analysis"
- **Paths relative to repo root**: `backend/app/...`, `frontend/src/...`

## Structure
1. **Prerequisites** — what must exist before starting
2. **Steps** — numbered, each with expected outcome
3. **Verification** — how to confirm it worked
4. **Troubleshooting** — common errors and fixes (optional)
5. **See also** — links to related docs or skills

## Formatting conventions
- TOML examples: ```toml
- Bash commands: ```bash
- Python: ```python
- JSON: ```json
- File paths: `backend/app/models.py`
- CLI flags: `--with-run`, `-p`, `--port`

---

# Screenshots for documentation

Reuse the `ui-change-review` screenshot procedure:

1. **Seed demo data**:
   ```bash
   DATABASE_URL=sqlite:////tmp/shots/demo.db uv run --project backend python dev/screenshots/seed_demo.py /tmp/shots --with-run
   ```

2. **Write shots.json** with the specific views you need:
   ```json
   {
     "base": "http://localhost:5173",
     "page": "/projects/<p>/analysis/<a>",
     "login": { "email": "demo@resoflow.local", "password": "demo-password" },
     "shots": [
       { "name": "methods-page", "tab": "Methods", "selector": "section[aria-label='Method checks']", "wait": 3000 },
       { "name": "parameters-page", "tab": "Parameters", "selector": "section[aria-label='Parameter table']" }
     ]
   }
   ```

3. **Capture**:
   ```bash
   NODE_PATH=frontend/node_modules node dev/screenshots/shoot.cjs /tmp/shots/shots.json /tmp/shots/out
   ```

4. **Embed** in Markdown (save PNGs to `docs/assets/` or similar):
   ```markdown
   ![Methods tab](assets/methods-page-light.png){: .light-only }
   ![Methods tab (dark)](assets/methods-page-dark.png){: .dark-only }
   ```

---

# Keeping examples honest

Documentation examples are validated by contract tests:

| Example type | Backend test | Frontend test |
|--------------|--------------|---------------|
| Method TOML docs examples | `test_method_docs_examples.py` | `docsExamples.contract.test.ts` |
| Parameter TOML | `test_parameter_contract.py` | `parameterToml.contract.test.ts` |
| Emitter contract | `test_method_emit_contract.py` | `methodToml.contract.test.ts` |

**When adding a TOML example to docs:**
1. Add the source TOML to `backend/tests/fixtures/method_contract/docs_examples/<name>.toml`
2. Run backend test to generate emitted version:
   ```bash
   uv run pytest backend/tests/test_method_docs_examples.py::test_backend_emits_the_shared_golden_bytes_and_round_trips -v
   ```
3. The emitted version lands in `docs_examples/emitted/<name>.toml` — this is what users see
4. Both tests verify parse → emit round-trips and ChemEx validation

---

# Traps

| Trap | Why it bites |
|------|--------------|
| **Example TOML not in contract tests** | Becomes stale; ChemEx may reject it |
| **Screenshot shows dev-only UI** | `--with-run` needed for committed results |
| **Paths absolute instead of relative** | Breaks when repo cloned elsewhere |
| **Dark mode screenshots missing** | Users in dark mode see broken images |
| **No verification step** | Reader can't confirm success |

---

# Done when

- [ ] Markdown written in `docs/user-guide.md` or `docs/plans/`
- [ ] Any TOML examples added to `docs_examples/` and contract tests pass
- [ ] Light + dark screenshots captured for new UI (if applicable)
- [ ] Screenshots saved to `docs/assets/` and referenced in Markdown
- [ ] `npm run build` passes (no broken links if using relative paths)
- [ ] Cross-references to skills use skill name: "see `api-endpoint` skill"

---

# References

- `docs/user-guide.md` — current documentation
- `backend/tests/test_method_docs_examples.py` — docs example validation
- `frontend/src/lib/docsExamples.contract.test.ts` — frontend docs example tests
- `dev/screenshots/seed_demo.py` — demo data seeding
- `dev/screenshots/shoot.cjs` — screenshot capture
- `ui-change-review` skill — contrast audit and screenshot procedure
