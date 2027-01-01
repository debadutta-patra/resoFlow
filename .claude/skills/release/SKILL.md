---
name: release
description: |
  Release preparation checklist for resoFlow. Stops before tagging/pushing/publishing.
  Covers: changelog, container images, deploy scripts, version bumps, docs.
  Hands off final publish steps to human.
---

# When to use / when not to

**Use for:**
- Preparing a new release (version bump, changelog, images)
- Any task that involves coordinating version numbers across the repo

**Do not use for:**
- Routine development (use other skills)
- Actual publishing (this skill stops before tag/push)

---

# Before you start

Read:
1. `CHANGELOG.md` — format and recent entries
2. `containers/images.env` — pinned base image digests
3. `containers/build.sh` — image build script
4. `containers/Containerfile.*` — 5 container definitions
4. `deploy/bundle.sh` — offline bundle for one's own machines, not published
5. `deploy/install.sh`, `deploy/uninstall.sh` — installers
6. `deploy/quadlet/`, `deploy/systemd/`, `deploy/macos/`, `deploy/windows/` — platform units
7. `backend/pyproject.toml` — backend version
8. `frontend/package.json` — frontend version
9. `docs/` — the documentation site sources (see the `docs-page` skill)

---

# Steps

## 1. Choose the version number

Follow SemVer: `MAJOR.MINOR.PATCH` (e.g., `0.2.0`, `1.0.0`).
- MAJOR: breaking changes, schema migrations
- MINOR: new features, new experiment modules
- PATCH: bug fixes, parser tweaks, UI polish

## 2. Update version numbers (must be in sync)

| File | Field | Example |
|------|-------|---------|
| `backend/pyproject.toml` | `version` | `0.2.0` |
| `frontend/package.json` | `version` | `0.2.0` |
| `containers/images.env` | (base image digests) | update if base images changed |

**Do not** create a git tag yet.

## 3. Update CHANGELOG.md

Add a new section at the top following the existing format:
```markdown
## Version X.Y.Z — YYYY-MM-DD

### Added
- ...

### Changed
- ...

### Fixed
- ...

### Migration notes
- ...
```

Reference PR numbers or commit SHAs where helpful.

## 4. Build and verify container images

```bash
cd containers
./build.sh --keep 1
```

Verify all 5 images built:
- `localhost/resoflow-base:<tag>`
- `localhost/resoflow-api:<tag>`
- `localhost/resoflow-worker:<tag>`
- `localhost/resoflow-chemex:<tag>`
- `localhost/resoflow-web:<tag>`

Check `podman images localhost/resoflow-*` shows the new tag and `latest`.

## 5. Update the collected licences

If Caddy, Postgres or Redis in `containers/images.env`, or `PODMAN_STATIC_VER` in
`deploy/bundle.sh`, changed since the last release:

```bash
python3 scripts/licenses/collect.py   # then look at the diff of deploy/licenses/
```

No images and no offline bundle are published: a bundle would mean passing on
other projects' programs, with the duties of their licences. The installer
downloads and builds everything on each machine.

## 6. Verify deploy scripts work

At minimum, syntax-check the installers:
```bash
bash -n deploy/install.sh
bash -n deploy/uninstall.sh
bash -n deploy/backup.sh
bash -n deploy/browse-roots.sh
bash -n deploy/resoflow-ctl.sh
```

Check quadlet files are valid:
```bash
podman play kube --dry-run deploy/quadlet/resoflow.pod
```

## 7. Update documentation

- The site pages for every user-visible change (see the `docs-page` skill's
  "which page to update" table); design notes go in `design-notes/`
- Check screenshots are current (use `ui-change-review` screenshot procedure)
- Move every roadmap item this release ships out of `docs/reference/roadmap.md`
  and into the changelog entry (its test catches the code-checkable half)
- The version the site shows and the changelog page must match the tag:
  `docs/reference/changelog.md` includes `CHANGELOG.md`, so a strict site build
  picks the new entry up. Confirm it does:

```bash
uv run --project scripts/docs zensical build --strict
```

- Regenerate anything derived from code, and commit the result:

```bash
python3 scripts/docs/generate_experiment_pages.py backend/app/services/fitting/chemex_registry.py docs/experiments
PYTHONPATH=backend uv run --project backend python scripts/docs/export_openapi.py
python3 scripts/docs/generate_rest_api_page.py
```

## 8. Run full test suite

```bash
# Backend
cd backend && uv run pytest -v

# Frontend
cd frontend && npm run test && npm run build && npm run lint
```

## 9. Final human steps (NOT automated)

**This skill stops here.** The human must:

1. Review the changes: `git diff HEAD~5..HEAD` (or since last release)
2. Commit the version bumps and changelog:
   ```bash
   git add backend/pyproject.toml frontend/package.json CHANGELOG.md containers/images.env
   git commit -m "chore(release): prepare vX.Y.Z"
   ```
3. Create and push the tag:
   ```bash
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin main --tags
   ```
4. Announce / deploy (never publish images or the offline bundle)

---

# Version locations checklist

`backend/tests/test_docs_citation.py` fails if any of these disagree; run it
first and let it tell you what you missed.

- [ ] `backend/pyproject.toml` — `version = "YYYY.M.PATCH"`
- [ ] `frontend/package.json` — `"version": "YYYY.M.PATCH"`
- [ ] `backend/uv.lock` and `frontend/package-lock.json` — the same version; the test does not
      read them (`uv lock --check` does the first)
- [ ] `docs/index.md` — the current release, not read by the test either
- [ ] `backend/app/services/reporting/provenance.py` — `RESOFLOW_VERSION`, which
      is what a run records and a report prints
- [ ] `backend/tests/fixtures/golden_reports/*.json` — `resoflow_version` (they
      compare full dicts against the constant)
- [ ] `CITATION.cff` — `version` and `date-released`
- [ ] `docs/reference/citing.md` — the current release and the BibTeX entry
- [ ] `CHANGELOG.md` — dated section at top
- [ ] `containers/images.env` — base image digests current?
- [ ] `backend/tests/test_upgrade.py` — after the release, set `LAST_RELEASE` to its
      newest migration and have `_fill` save what that release saves, so the next
      upgrade is tested from there

---

# Traps

| Trap | Location | Why it bites |
|------|----------|--------------|
| **Frontend/backend version drift** | `pyproject.toml` vs `package.json` | UI shows wrong version |
| **Forgot to update base image digests** | `images.env` | Builds non-reproducible; security updates missed |
| **Changelog missing migration notes** | `CHANGELOG.md` | Users don't know about breaking changes |

---

# Done when (automated portion)

- [ ] Version numbers match in `pyproject.toml` and `package.json`
- [ ] `CHANGELOG.md` has new entry with Added/Changed/Fixed/Migration
- [ ] `containers/build.sh` completes successfully (5 images)
- [ ] All backend tests pass
- [ ] All frontend tests/lint/build pass
- [ ] Deploy scripts syntax-check cleanly

**Human takes over for:** tag, push, announcement.

---

# References

- `CHANGELOG.md` — format reference
- `containers/build.sh` — image build process
- `deploy/bundle.sh` — offline bundle for one's own machines, not published
- `deploy/install.sh` — installer entry point
- `docs/user-guide.md` — user documentation
