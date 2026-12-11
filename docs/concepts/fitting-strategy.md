# Fitting strategy

An exchange fit has many parameters, several of them correlated, and a χ² surface with more than one minimum. A good strategy narrows the problem in stages and checks each stage before the next. This page describes the strategies resoFlow's method templates encode.

## Global or individual

| Fit mode | What is shared | Use it when |
| --- | --- | --- |
| **Global** | `PB` and `KEX_AB` across all selected residues | The residues report one process, for example a single conformational change |
| **Individual** | Nothing; each residue gets its own `PB` and `KEX_AB` | You are checking whether residues agree, before fitting them globally |

A common approach is to fit residues individually first, check that their kex and pB cluster together, and then fit the consistent ones globally. Residues whose individual values are very different may report a different process.

## Multi-step methods

Each step in a ChemEx method is a full fit whose results carry over to the next. Typical patterns:

| Pattern | Steps | Template |
| --- | --- | --- |
| Grid, then refine | 1. Grid over `PB` × `KEX_AB` with per-residue parameters fitted at each point. 2. Release `PB` and `KEX_AB` and fit everything. | **GRID → TRF refine** |
| Global, then local | 1. Fit `PB` and `KEX_AB` on a subset of well-behaved residues. 2. Fix them and fit `DW_AB` for all residues. | **Two-step: global → local fits** |
| Stochastic search, then refine | 1. Differential evolution over `PB` and `KEX_AB`. 2. Full fit from the best point. | **DE seeding → TRF** |
| Fit, then statistics | Add a final step that refits and runs Monte Carlo and bootstrap. | **Final statistics step (MC + BS)** |

Use **Test on 1 residue** before running a long method: it runs every step on one residue with no statistics and a coarse grid.

## Judging a fit

1. **Reduced χ²** should be close to 1. Much higher values mean the model, the starting point or the error estimates are wrong.
2. **Residuals** should look random. A systematic pattern across offsets or frequencies means the model misses something.
3. **Parameters at a bound** are not determined by the data.
4. **Correlations**: resoFlow's checks note pairs of fitted parameters with |ρ| > 0.9. Strongly correlated parameters cannot be reported independently.
5. **Data per parameter**: resoFlow warns when a residue has fewer than 10 data points per residue-specific fitted parameter.
6. **Grid edges**: a grid minimum on the edge of the scanned range means the true minimum may lie outside it.

## Choosing between models

More states always fit at least as well, so a lower χ² alone does not justify a three-state model. Prefer the simpler model unless the more complex one:

- removes a systematic pattern in the residuals;
- improves χ² by more than the extra parameters explain, judged with a statistical test such as an F-test or an information criterion;
- gives physically sensible, well-determined parameters.

Run each model as its own analysis or step and compare them on the Results page.

## Combining CEST and CPMG

CEST is most sensitive to slow exchange and gives the sign of Δϖ; CPMG is most sensitive to faster exchange. When a process falls where both are informative, a joint fit in a [combined exchange analysis](../user-guide/exchange-analysis.md) constrains kex and pB better than either alone.

1. Fit each dataset alone first, in separate analyses.
2. Compare their kex and pB. If they disagree strongly, find out why before combining.
3. Seed the combined analysis from the CEST run with **Inherit from run**.
4. Start from the **2-state CEST + CPMG** or **GRID → TRF refine (CEST + CPMG)** template.

## Common pitfalls

- **Global kinetics from one CEST B1 field.** Without a second field, kex and pB are poorly separated.
- **Fitting R2 of state B per residue.** Usually undetermined; tie it to state A or fit one global value.
- **CPMG at a single static field.** pB and Δϖ trade off; add a second field.
- **Starting CPMG Δϖ at 0 ppm.** The fit cannot move. Start at 2 ppm or seed from Rex.
- **Including residues without exchange in a global fit.** They add data but no information about kex, and can pull the fit. Use the Rex cutoff or picks to select residues.
