# Developer

These pages are for people changing resoFlow's code: lab developers, ChemEx collaborators and AI coding agents. Start with [Architecture](architecture.md) and [Conventions and invariants](conventions.md); most review comments come from those rules.

| Page | Covers |
| --- | --- |
| [Architecture](architecture.md) | Components, queues, the life of a fit, data on disk |
| [Repository map](repository-map.md) | What lives where |
| [Development setup](development-setup.md) | Running the stack locally |
| [Conventions and invariants](conventions.md) | Rules every change must keep, and why |
| [Adding an experiment module](adding-an-experiment.md) | From ChemEx plugin to frontend plugin |
| [TOML contract](toml-contract.md) | Keeping the backend and frontend TOML codecs in step |
| [ChemEx integration](chemex-integration.md) | `resoflow.chemex_api`, the engine and launchers |
| [Results bundle and output parsing](results-bundle.md) | How ChemEx output becomes structured results |
| [Reporting pipeline](reporting.md) | WeasyPrint reports and figures |
| [Structure viewer internals](structure-viewer-internals.md) | ViewSpec, the colour resolver and the exporters |
| [Testing](testing.md) | Test suites, golden files and CI |
| [Contributing and releases](contributing.md) | Branches, commits, pull requests and releases |
| [Writing documentation](writing-docs.md) | How these docs are built and kept accurate |
| [Python API reference](python-api.md) | Generated from docstrings |
| [REST API reference](rest-api.md) | The HTTP API |

The repository also contains task-specific instructions for coding agents in `.claude/skills/`. Each developer page names the skill that covers the same task.
