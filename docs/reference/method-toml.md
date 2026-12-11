# Method TOML

A ChemEx method file lists the fitting steps. resoFlow's [Methods tab](../user-guide/methods.md) writes it in ChemEx's version 2 format. Every example on this page is pinned by the same contract tests that keep the backend and frontend emitters in step: each file is parsed, emitted and round-tripped, so the examples are exactly what resoFlow writes. They are docs-owned files, kept out of the repository's test fixtures. The examples are added in phase 1; until then each section carries a placeholder naming the file it needs.

## Structure

| Element | Meaning |
| --- | --- |
| `FORMAT_VERSION = 2` | First line of every file |
| `[NAME]` | One table per step. The name is also the step's output folder |
| `INCLUDE`, `EXCLUDE` | Residues for this step: `"ALL"`, or a list of residue numbers or names |
| `ROLES` | Ordered list of `{ FIT = [...] }`, `{ FIX = [...] }`, `{ CONSTRAIN = [...] }`; later entries win |
| `ROLES_FROM` | Start from the roles of an earlier step |
| `[NAME.SEARCH.GRID]` | A grid search: `AXES` |
| `[NAME.SEARCH.DE]` | Differential evolution: `SEED`, `COORDINATES` |
| `STATISTICS` or `[NAME.STATISTICS.*]` | Monte Carlo, bootstrap, nucleus bootstrap and MCMC |

## The smallest method

A `[DEFAULT]` step with nothing in it uses ChemEx's default roles for the model and experiments.

!!! example "TOML example placeholder · `01_minimal_default`"
    The smallest method: a `[DEFAULT]` step with only the defaults.
    Add it as `docs/examples/method/01_minimal_default.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

## Ordered roles

Roles apply top to bottom. Here `PB` and `KEX_AB` are fixed and `DW_AB` is fitted:

!!! example "TOML example placeholder · `02_ordered_roles`"
    Ordered roles: `PB` and `KEX_AB` fixed, `DW_AB` fitted.
    Add it as `docs/examples/method/02_ordered_roles.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

A broad rule followed by exceptions: fix `DW_AB` everywhere, fit it for one residue, and make a second residue share that value.

!!! example "TOML example placeholder · `03_broad_rule_exceptions`"
    A broad rule with exceptions: `DW_AB` fixed everywhere, fitted for one residue, shared by a second.
    Add it as `docs/examples/method/03_broad_rule_exceptions.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

## Selectors and constraints

A selector is a parameter name followed by qualifiers: `NUC->` (residue and nucleus), `B0->` (field) and `T->` (temperature). A constraint is an equation with parameters in square brackets.

!!! example "TOML example placeholder · `04_selectors_constraints`"
    A selector (`NUC->`, `B0->`, `T->`) and an inequality constraint.
    Add it as `docs/examples/method/04_selectors_constraints.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

## Several steps

A global fit on selected residues, then per-residue fits that take its roles and fix the kinetics:

!!! example "TOML example placeholder · `05_multi_step`"
    Several steps: a global fit, then per-residue fits that inherit and fix the kinetics.
    Add it as `docs/examples/method/05_multi_step.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

## Selection

`INCLUDE` and `EXCLUDE` take residue names or numbers. Selection belongs to each step.

!!! example "TOML example placeholder · `06_selection`"
    Per-step selection with `INCLUDE` and `EXCLUDE`.
    Add it as `docs/examples/method/06_selection.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

## Grid search

Axes take three forms: `values(...)` lists points, `lin(start, stop, n)` spaces n points linearly, and `log(start, stop, n)` spaces them logarithmically.

!!! example "TOML example placeholder · `07_grid`"
    A grid search over `values(...)`, `lin(...)` and `log(...)` axes.
    Add it as `docs/examples/method/07_grid.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

## Differential evolution

Coordinates take `lin(start, stop)` or `log(start, stop)` ranges. `SEED` is an unsigned 64-bit integer that makes the search reproducible.

!!! example "TOML example placeholder · `08_de`"
    Differential evolution with a `SEED` and `COORDINATES` ranges.
    Add it as `docs/examples/method/08_de.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

ChemEx's own three-state example, restricted to one residue:

!!! example "TOML example placeholder · `12_chemex_method_de`"
    ChemEx's own three-state differential-evolution example, restricted to one residue.
    Add it as `docs/examples/method/12_chemex_method_de.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

## Statistics

The compact form gives the number of replicates (or MCMC steps) for each method:

!!! example "TOML example placeholder · `09_statistics_compact`"
    Statistics in the compact form: replicate and step counts.
    Add it as `docs/examples/method/09_statistics_compact.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

The expanded form sets seeds and, for MCMC, the burn-in:

!!! example "TOML example placeholder · `10_statistics_expanded`"
    Statistics in the expanded form: seeds and MCMC burn-in.
    Add it as `docs/examples/method/10_statistics_expanded.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

| Table | Keys |
| --- | --- |
| `MC`, `BS`, `BSN` | `REPLICATES`, `SEED` |
| `MCMC` | `STEPS`, `BURN`, `SEED` |

## Version 1 files

resoFlow reads older version 1 method files and converts them. A v1 step and its v2 equivalent emit identical files:

!!! example "TOML example placeholder · `11_v2_equivalent`"
    A version 1 step and its version 2 equivalent, which emit identical files.
    Add it as `docs/examples/method/11_v2_equivalent.toml` once it is pinned by the method
    contract test, then include it here with a snippet line.

Some v1 settings, such as inequality constraints and legacy MCMC options, have no v2 equivalent. The import preview lists them as not imported.

## See also

- [ChemEx documentation](https://chemex.readthedocs.io/) for the full method syntax.
- [TOML contract](../developer/toml-contract.md) for how these examples are tested.
