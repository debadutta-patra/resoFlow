## Summary

<!-- What changed and why, in two or three sentences. -->

## Testing

<!-- Commands run, and what you checked by hand. -->

- [ ] `cd backend && uv run pytest`
- [ ] `cd frontend && npm run lint && npm test && npm run build`

## Docs impact

The documentation site (`docs/`, built by the `docs` CI job) fails the pull
request if a page references test fixture data or if a published example no
longer matches the code. Tick what applies:

- [ ] **No page needs a change.** The change is internal, or the prose already
      describes the behaviour.
- [ ] **Pages updated in this PR.** List them:
      <!-- docs/user-guide/… -->
- [ ] **Generated pages re-run and committed.** The experiment pages, the REST
      reference or `docs/assets/openapi.json` changed:
      ```bash
      python3 scripts/docs/generate_experiment_pages.py backend/app/services/fitting/chemex_registry.py docs/experiments
      PYTHONPATH=backend uv run --project backend python scripts/docs/export_openapi.py
      python3 scripts/docs/generate_rest_api_page.py
      ```
- [ ] **New environment variable, installer flag or CLI command** documented in
      `docs/reference/environment-variables.md`, `docs/administration/installer-options.md`
      or `docs/reference/cli.md`.
- [ ] **Screenshots needed.** List the pages and views; add them under
      `docs/assets/screens/` in light and dark. Never seed demo data from the
      test fixtures.

See the `docs-page` skill for which page each kind of change touches.
