---
name: ui-change-review
description: |
  Checklist and procedures for reviewing visible frontend changes in resoFlow.
  Use after any modification to React components, styles, plots, or user-facing text.
---

# When to use / when not to

**Use for:**
- Any change to `frontend/src/components/`, `frontend/src/pages/`, `frontend/src/lib/` (visual logic)
- Changes to `frontend/src/index.css` (Tailwind palette remapping)
- Changes to Plotly chart components (`components/Plot.tsx`)
- Theme/context changes (`context/ThemeContext.tsx`)

**Do not use for:**
- Backend-only changes (use respective backend skills)
- Non-visual frontend logic changes (pure TypeScript utilities without UI impact)
- Test-only changes

---

# Before you start

Read:
1. `CLAUDE.md` → Invariants: React Context only state, `PascalCase.tsx`/`camelCase.ts`, Plotly via `Plot.tsx`
2. `frontend/src/index.css` — Tailwind palette remapping, dark mode mapping
3. `frontend/src/context/ThemeContext.tsx` — light/dark mode
4. `frontend/src/components/Plot.tsx` — Plotly defaults
5. `dev/contrast_audit.py` — WCAG contrast check
6. `dev/screenshots/seed_demo.py` — demo data seeding
7. `dev/screenshots/shoot.cjs` — screenshot capture

---

# Required checks (run in order)

## 1. TypeScript + lint + tests

```bash
cd frontend
npm run build        # runs tsc -b (type check + emit)
npm run lint         # eslint
npm run test         # vitest
```

All must pass with zero errors.

## 2. Contrast audit (WCAG AA)

```bash
python3 dev/contrast_audit.py [--fix] [files...]
```

- Checks text colours against card backgrounds (white/slate-50 light, slate-900/slate-800 dark)
- Resolves Tailwind classes through CSS variable remapping in `index.css`
- Dark mode uses a different mapping — the middle shades are *surfaces*, so `text-slate-300…600` fails there
- `--fix` rewrites a failing `dark:text-…` in place, and a **bare** `text-…` (no `dark:` sibling) becomes a pair: `text-slate-900 dark:text-slate-200`, because a bare token applies in both themes
- `:hover` / `:focus` variants are deliberately skipped — state colours are not audited
- Known stock shades (incl. `sky-500…800`) are understood, so it can suggest them instead of "no passing shade"

**Run on:** changed component files, or the default set (`components/methods/*.tsx`, `components/chemex/*.tsx`).
**Full app:** `python3 dev/contrast_audit.py --fix $(find frontend/src -name '*.tsx' | sort)` — run it 2–3 times until it reports `0 failing text classes`, then review the diff (79 files, ~1.6k lines last time) before committing.

## 3. Visual regression screenshots (light + dark)

### 3.1 Start the full stack
```bash
./dev.sh   # starts backend + frontend + DB
```

### 3.2 Seed demo data
```bash
DATABASE_URL=sqlite:////tmp/shots/demo.db uv run --project backend python dev/screenshots/seed_demo.py /tmp/shots --with-run
# Prints URL path like: /projects/<p>/analysis/<a>
```

### 3.3 Write shots.json
Minimal template (save as `/tmp/shots/shots.json`):
```json
{
  "base": "http://localhost:5173",
  "page": "/projects/<p>/analysis/<a>",
  "login": { "email": "demo@resoflow.local", "password": "demo-password" },
  "shots": [
    { "name": "methods-tab", "tab": "Methods", "selector": "section[aria-label='Method checks']", "wait": 3000 },
    { "name": "parameters-tab", "tab": "Parameters", "selector": "section[aria-label='Parameter table']" },
    { "name": "results-tab", "tab": "Results", "selector": "section[aria-label='Residue profiles']" }
  ]
}
```

### 3.4 Capture screenshots
```bash
NODE_PATH=frontend/node_modules node dev/screenshots/shoot.cjs /tmp/shots/shots.json /tmp/shots/out
```

Produces `<name>-light.png` and `<name>-dark.png` in `/tmp/shots/out/`.

### 3.5 Review
- Open both light/dark pairs side by side
- Verify no layout shifts, colour regressions, missing elements
- Check Plotly charts render in both themes (`Plot.tsx` handles theme)

## 4. Theme and plot verification

- Toggle theme in UI (ThemeToggle) — verify all pages adapt
- Check Plotly charts: `components/Plot.tsx` applies `theme` prop (light/dark) to layout
- Verify CSS variables in `index.css` cover all used Tailwind colours

---

# Traps

| Trap | Location | Why it bites |
|------|----------|--------------|
| **Skipping `npm run build`** | `package.json:8` | Type errors only caught at build; `dev` doesn't type-check |
| **Contrast only checked in light mode** | `contrast_audit.py:46-70` | Dark mode remaps colours differently; text may become invisible |
| **Plotly not themed** | `Plot.tsx` | Charts stay light in dark mode if `theme` prop not passed |
| **Demo data missing** | `seed_demo.py` | Screenshots show empty states instead of real content |
| **Forgetting `--with-run`** | `seed_demo.py:10` | Methods page needs committed results for GRID surface, step values |
| **CSS variable remapping missed** | `index.css` | Tailwind classes like `text-blue-600` map to CSS vars; stock contrast tables wrong |

---

# Done when

- [ ] `npm run build` passes (type check + emit)
- [ ] `npm run lint` passes
- [ ] `npm run test` passes (vitest)
- [ ] `python3 dev/contrast_audit.py` reports 0 failing classes (or `--fix` applied and re-verified)
- [ ] Light + dark screenshots captured for affected pages
- [ ] Visual review: no regressions in layout, colours, Plotly charts, text contrast
- [ ] Theme toggle works on all affected pages

---

# References

- `CLAUDE.md` → Invariants: Context-only state, `PascalCase.tsx`, Plotly via `Plot.tsx`
- `frontend/src/index.css` — Tailwind → CSS variable mapping
- `dev/contrast_audit.py` — WCAG AA check (4.5:1)
- `dev/screenshots/seed_demo.py` — demo data seeding
- `dev/screenshots/shoot.cjs` — Playwright screenshot capture
