# Contributing and releases

## Workflow

1. Open an issue or describe the change first if it is large.
2. Branch from `main` as `feat/<topic>`, `fix/<topic>` or `docs/<topic>`. CI runs on `feat/**` pushes.
3. Keep the [conventions and invariants](conventions.md).
4. Add or update tests, including contract and golden tests where they apply.
5. Update the documentation pages your change affects. See [Writing documentation](writing-docs.md).
6. Open a pull request to `main`.

## Commits

Use conventional commits with a scope, in the imperative:

```text
feat(structure-viewer): choose the model of a multi-model structure
fix(a11y): correct text contrast across the app
docs: map the structure viewer
chore(ci): add a workflow that runs the suite and the export smoke tests
```

## Pull request checklist

- [ ] Tests pass locally: `uv run pytest`, `npm run lint`, `npm run test`, `npm run build`.
- [ ] TOML contract tests pass if TOML output changed.
- [ ] New UI text passes `dev/contrast_audit.py` in both themes.
- [ ] Database changes have an Alembic migration (`db-migration` skill).
- [ ] Documentation updated, or "no docs impact" stated.
- [ ] Screenshots of UI changes in light and dark themes.

## Releases

The coding-agent skill `release` has the full procedure. In outline:

1. Choose the version number and set it in `backend/pyproject.toml` and `frontend/package.json`.
2. Add a `CHANGELOG.md` entry with Added, Changed, Fixed and Migration notes.
3. Build and check the images: `./containers/build.sh`. If Caddy, Postgres, Redis or the Podman of the offline bundle changed since the last release, run `python3 scripts/licenses/collect.py`, which updates their licence texts in `deploy/licenses/`.
4. Check the installers on a clean machine.
5. Update the documentation and its changelog page.
6. Run the full test suites.
7. Commit, then tag and push the tag. Tagging is done by a person, not by automation.

A release is the tagged source: no images and no offline bundle are published. The installer builds them on each machine.

## Licence

resoFlow is GPL-3.0-or-later. By contributing you agree that your contribution is licensed the same way.
