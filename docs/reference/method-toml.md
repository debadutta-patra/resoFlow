# Method TOML

A ChemEx method file lists the fitting steps. resoFlow's [Methods tab](../user-guide/methods.md) writes it in ChemEx's version 2 format. Every example on this page is included from a docs-owned file pinned by a test: the file must parse, emit back to exactly its own bytes, and be accepted by ChemEx. So each example is exactly what resoFlow writes, and it cannot drift from the code without failing the suite.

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

```toml
--8<-- "docs/examples/method/01_minimal_default.toml"
```

## Ordered roles

Roles apply top to bottom. Here `PB` and `KEX_AB` are fixed and `DW_AB` is fitted:

```toml
--8<-- "docs/examples/method/02_ordered_roles.toml"
```

A broad rule followed by exceptions: fix `DW_AB` everywhere, fit it for one residue, and make a second residue share that value.

```toml
--8<-- "docs/examples/method/03_broad_rule_exceptions.toml"
```

## Selectors and constraints

A selector is a parameter name followed by qualifiers, each at most once. A constraint is an equation with parameters in square brackets.

| Qualifier | Selects by | Example |
| --- | --- | --- |
| `NUC->` | Residue and nucleus | `NUC->G23N` |
| `B0->` | Static field in MHz | `B0->800.13MHz` |
| `T->` | Temperature in °C | `T->25.0C` |
| `[P]->`, `[L]->` | Total protein or ligand concentration in M | `[L]->1.0E-04M` |
| `D2O->` | D₂O fraction, between 0 and 1 | `D2O->0.1` |

A condition other than the field works only if the experiment files give it. ChemEx then fits separate values for each temperature or concentration of the parameters that depend on it.

```toml
--8<-- "docs/examples/method/04_selectors_constraints.toml"
```

## Several steps

A global fit on selected residues, then per-residue fits that take its roles and fix the kinetics:

```toml
--8<-- "docs/examples/method/05_multi_step.toml"
```

## Selection

`INCLUDE` and `EXCLUDE` take residue names or numbers. Selection belongs to each step.

```toml
--8<-- "docs/examples/method/06_selection.toml"
```

## Grid search

Axes take three forms: `values(...)` lists points, `lin(start, stop, n)` spaces n points linearly, and `log(start, stop, n)` spaces them logarithmically.

```toml
--8<-- "docs/examples/method/07_grid.toml"
```

## Differential evolution

Coordinates take `lin(start, stop)` or `log(start, stop)` ranges. `SEED` is an unsigned 64-bit integer that makes the search reproducible.

```toml
--8<-- "docs/examples/method/08_de.toml"
```

A three-state exchange model with differential evolution over both rate constants and both populations, then the fit itself:

```toml
--8<-- "docs/examples/method/12_chemex_method_de.toml"
```

## Statistics

The compact form gives the number of replicates (or MCMC steps) for each method:

```toml
--8<-- "docs/examples/method/09_statistics_compact.toml"
```

The expanded form sets seeds and, for MCMC, the burn-in:

```toml
--8<-- "docs/examples/method/10_statistics_expanded.toml"
```

| Table | Keys |
| --- | --- |
| `MC`, `BS`, `BSN` | `REPLICATES`, `SEED` |
| `MCMC` | `STEPS`, `BURN`, `SEED` |

## Version 1 files

resoFlow reads older version 1 method files and converts them. This is the version 2 file that a converted step produces: `PB` fixed, `KEX_AB` fitted.

```toml
--8<-- "docs/examples/method/11_v2_equivalent.toml"
```

Some v1 settings, such as inequality constraints and legacy MCMC options, have no v2 equivalent. The import preview lists them as not imported.

## See also

- [ChemEx documentation](https://chemex.readthedocs.io/) for the full method syntax.
- [TOML contract](../developer/toml-contract.md) for how these examples are tested.
