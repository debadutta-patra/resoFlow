---
name: frontend-server-state
description: |
  Procedures for React hooks that load and persist server state (settings, mappings, selections)
  without request loops, stale selections, or silent save failures.
  Use when modifying: frontend/src/hooks/*.ts (especially useStructureViewer, useProjectSettings,
  useParameterEditor, useMethodEditor), components that own persisted view state, or the
  backend endpoints they PATCH.
---

# When to use / when not to

**Use for:**
- A hook that fetches on mount and/or auto-saves to an endpoint
- Persisting a view/selection `{ view_spec, saved_views }`-style object
- Reconciling a saved selection (file, analysis, step, metric) against what the server still has
- Fixing "it keeps requesting", "my change did not save", or "the page stays broken after a fix"

**Do not use for:**
- Pure client state (modals, filters) that never leaves the browser
- Backend persistence mechanics alone → the JSON-column note below plus `api-endpoint`

---

# Before you start

1. `CLAUDE.md` → "Structure viewer invariants" (ViewSpec canonical, JSON columns, load-once effects)
2. The hook you are changing, read end to end — especially every `useEffect` dependency list
3. The endpoint's PATCH handler (does it merge? replace? validate?)

---

# The four failure modes (all seen in this repo)

| Symptom | Cause | Fix |
|---|---|---|
| Hundreds of `GET /files` + `/sources` | Mount effect depends on a callback whose identity changes with loaded data (`loadSettings` depends on `sources`) | Split effects: mount fetches stable resources; a second effect calls the data-dependent loader |
| PATCH returns 200 but nothing changes | Handler mutated the loaded JSON dict in place and reassigned the same object; SQLAlchemy saw no change | Backend: `raw = dict(project.settings or {})`, assign, `flag_modified(project, "settings")` |
| Blank page after a deleted/renamed object | Saved reference points at something gone; every request 404s forever | `reconcileStructureFile`-style pass once the listing has loaded, persisted back; a 404 from the resource route also clears the stale id |
| Banner never clears | Error set on failure, never reset | `setError(null)` at the start of each retry; surface `detail` |

---

# Procedures

## Add a fetched resource

1. State for the data, plus a `loaded` flag — nothing may react before the first answer. Set it in `finally` for data that is only read. If an autosave waits for it, set it **only after a successful load**: otherwise a failed request saves the defaults over the stored state. Show the failure with a way to load again (`settingsError` and `mergeViewSpec` in `useStructureViewer`).
2. Fetch in a `useCallback` whose deps are **stable ids only** (`projectUuid`), not arrays/callbacks from other data.
3. Call it from a mount effect with that stable dependency list.
4. Any effect that consumes the data must guard on the `loaded` flag, so an empty list during loading never wipes a valid selection.

## Persist a change

1. Build the payload from a **ref** (`viewStateRef`) so the debounce never closes over stale state.
2. Debounce (~500 ms) and skip the state write-back on success — writing the response back changes identity and retriggers the save.
3. Backend: validate on read (`load_*`), store a fresh dict, `flag_modified`.
4. Test the **storage**, not just the response: re-read the row in a new session (see `test_structure_view_spec.py::test_patch_persists_when_the_project_already_has_settings`).

## Reconcile a saved selection

```ts
// after the listing loads
const { file, changed } = reconcileStructureFile(files, viewSpec.structure.file);
if (changed) { /* patch the canonical state + the selection state */ }
```
Keep the reconciler pure and unit-tested (`lib/viewSpec.ts`), and have the resource route's 404 clear the selection when its `detail` actually names a missing file (not a missing route).

## Error handling

- Capture `err.response.data.detail` when `typeof detail === 'string'`.
- Clear the previous error when a retry starts.
- Never unmount the thing you are debugging on error — overlay the message (the Mol\* incident).

---

# Required checks

```bash
cd frontend && npx tsc -b && npm run test && npm run build
cd backend && uv run pytest <the endpoint's test module> -q
```

After deploying: check the API log for request counts — a healthy page load is one request per resource, not dozens.

---

# Traps

| Trap | Why it bites |
|---|---|
| `useEffect(..., [loadX])` where `loadX` depends on fetched data | Infinite refetch loop |
| Setting state with a fresh array on every response | Identity changes even when content is equal → retriggers dependents |
| Debounced save reading `settings` from the closure | Saves a stale view |
| Assuming 200 means persisted | SQLAlchemy silently skips in-place JSON mutations |
| Blaming the backend for a stale browser | `index.html` names hashed bundles; a cached shell runs old code against a new API (Caddy sends `no-cache` for it) |

---

# Done when

- [ ] One request per resource on mount (verify in the API log)
- [ ] Save round-trips across a fresh session, asserted by a test
- [ ] A deleted/renamed target is reconciled automatically and persisted
- [ ] Errors surface the server's detail and clear on retry
