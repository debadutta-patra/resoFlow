---
name: repo-map-update
description: |
  Procedures for keeping CLAUDE.md and design-notes/REPO_GRAPH.md true when the module layout changes.
  Use when adding or renaming a router, a services/ subtree, a frontend page/component family,
  a Celery queue task module, a skill, or a CI/test area — and whenever a change makes the map
  stale (the map silently rot for 28 commits during the Structure Viewer work).
---

# When to use / when not to

**Use for:**
- Adding/renaming/removing a file under `backend/app/routers/` or `backend/app/services/`
- Adding a page or a component family under `frontend/src/`
- Registering a new Celery task module or queue
- Adding/removing a test module family, golden fixture set, or CI job
- Adding/removing a skill

**Do not use for:**
- Changes inside an existing module that do not alter the interface (rename a local helper)
- User-facing feature documentation (that is `docs-page`)

---

# Before you start

1. `CLAUDE.md` — the Map/Stack/Invariants blocks (it is loaded into every session, so keep it terse)
2. `design-notes/REPO_GRAPH.md` — section headers, the two mermaid graphs, the tables
3. Confirm the new module's **real exports** (`grep -nE "^(def|class) |^export (function|const|interface|type)"`) — never guess names

---

# What to update

| Change | `CLAUDE.md` | `REPO_GRAPH.md` |
|---|---|---|
| New router file | Map: `routers/` line if it changes the shape | §1.2 graph node + edge from `main`; §2.2 row (prefix, key endpoints, deps) |
| New `services/` subtree | Map: one line naming the subtree and its entry module | §1.2 subgraph + edges; new §2.x table with `Exports / Depends on / Consumed by`; renumber later §2.x headers |
| New frontend page or component family | Map: `frontend/src/` line | §1.3 graph; §2.7 rows |
| New Celery queue/task | Stack or Commands if the worker command changes | §1.1 queue table |
| New boundary (container, cache, external service) | Invariants if it is a rule | §3 row: where crossed + contract/guardrails |
| New test family / golden set / CI job | Commands | §4 row |
| New skill | The `## Skills` list in `CLAUDE.md` | — |

**Renumbering:** sections are `§2.1…§2.n`; inserting one means renumbering the rest. There are no cross-references by number, so it is safe — but do it in one pass.

---

# Procedures

1. **Collect facts first.** List the module's public symbols and its importers:
   ```bash
   grep -nE "^(def|class) " backend/app/services/<area>/*.py
   grep -rn "from .*services.<area>" backend/app | cut -d: -f1 | sort -u
   ```
2. **Add the graph nodes** in `§1.2`/`§1.3` with the same short-label style (`view_spec.py (versioned spec + migration)`).
3. **Add or extend the table row** with real dependency names, not prose.
4. **Update `CLAUDE.md` only if the one-line summary changed** — it must stay scannable; detail belongs in REPO_GRAPH.
5. Keep the two documents consistent: a path added to one must be reachable in the other.

---

# Required checks

```bash
# every path mentioned in the docs exists
python3 - <<'PY'
import re, pathlib
for doc in ("CLAUDE.md", "design-notes/REPO_GRAPH.md"):
    text = pathlib.Path(doc).read_text()
    missing = [p for p in re.findall(r"`((?:backend|frontend|docs|containers|deploy|dev|\.claude)/[\w./*-]+)`", text)
               if "*" not in p and not pathlib.Path(p).exists()]
    print(doc, "missing:", missing or "none")
PY
# mermaid renders (no unquoted special chars in labels)
grep -n "subgraph\|-->" design-notes/REPO_GRAPH.md | head -40
```

Visual check: open `design-notes/REPO_GRAPH.md` in a Markdown preview and confirm both graphs render.

---

# Traps

| Trap | Why it bites |
|---|---|
| Documenting function names from memory | They drift; grep the exports |
| Adding detail to `CLAUDE.md` | It is loaded every session — bloat costs tokens and attention |
| Letting a section keep an obsolete name ("3.3k LOC") | Readers trust it and are misled |
| Forgetting the test index | The map looks current while the tests are undiscoverable |
| Adding a skill without listing it in `CLAUDE.md` | Agents will not know it exists |

---

# Done when

- [ ] Every path mentioned exists (check script above)
- [ ] Both graphs render in a Markdown preview
- [ ] Router/service tables name real symbols
- [ ] `CLAUDE.md` Map/Stack/Invariants still accurate and terse
- [ ] `## Skills` list matches `.claude/skills/`
