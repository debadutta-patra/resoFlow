# Parameter TOML

A ChemEx parameter file sets starting values and, optionally, bounds. resoFlow's [Parameters tab](../user-guide/parameters.md) writes it as `parameters.toml`.

## Example

The values below are illustrative, not from a real dataset. The file itself is included from `docs/examples/parameters/`, and the test suite reads it with ChemEx so the syntax cannot rot.

```toml
--8<-- "docs/examples/parameters/example.toml"
```

## Sections

| Section | Contents |
| --- | --- |
| `[GLOBAL]` | Values for every residue, unless a residue has its own: usually `PB`, `KEX_AB`, `TAUC_A`, and for CPMG often `DW_AB` |
| `[CS_A]`, `[DW_AB]`, `[R1_A]`, `[R2_A]`, … | One section per parameter, one line per residue |

Residue keys follow the experiment's residue-key format, for example `10N` or `G10N`. resoFlow compares residues by meaning, not text, so `G10N`, `10N` and `GLY10N` are the same residue.

If the experiments differ in temperature or concentration, a name can carry the condition: `"KEX_AB, T->25.0C"`. TOML requires quotes around such a name. The bare name applies to all conditions. The qualifiers are those of the [method file](method-toml.md#selectors-and-constraints).

## Value forms

| Form | Meaning |
| --- | --- |
| `x` | Starting value; ChemEx's default bounds apply |
| `[x]` | The same |
| `[x, lower]` | Starting value and lower bound; the upper bound stays ChemEx's default |
| `[x, lower, upper]` | Starting value and both bounds. resoFlow writes this full form when you set bounds |
| `[x, lower, upper, step]` | Also a brute-force step; resoFlow keeps it unchanged |

Explicit bounds replace ChemEx's defaults and set the prior support for MCMC.

## Precedence

ChemEx applies the **last** matching entry in file order, not the most specific. resoFlow writes `[GLOBAL]` first, so a residue's own value overrides the global one. A file edited by hand with `[GLOBAL]` after a per-residue section would make the global value win everywhere.

Setting a value for a parameter that is constrained by default (for example `R2_B`, which defaults to `= [R2_A]`) removes that constraint.

## Excluded residues

resoFlow records excluded residues in the analysis, not as commented-out lines. When you import a file that came from an older resoFlow version with commented residue lines, they are converted to exclusions.

## Obsolete names

ChemEx 2026.9 rejects the temperature-coefficient parameters `DWP_*` and `DWM_*`. resoFlow's import converts them to `DW0_*` and `DW1_*` and shows the conversion first.

## Continuing from a run

ChemEx writes `run_info/restart.toml` with the final state of a run. It is a valid parameter file. **Continue from Run (restart.toml)** in the Starting values menu creates a new analysis that starts from it.
