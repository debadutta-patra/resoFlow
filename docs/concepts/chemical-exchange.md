# Chemical exchange in NMR

Chemical exchange is any process that moves a nucleus between environments with different chemical shifts: a conformational change, ligand binding, folding, or proton exchange. When it happens on the microsecond-to-second timescale, it changes NMR signals in ways that let you measure the rates and populations of the states involved, including states too sparsely populated to see directly.

## Two-state exchange

The simplest model has a major state A and a minor state B:

$$
\mathrm{A} \underset{k_{BA}}{\overset{k_{AB}}{\rightleftharpoons}} \mathrm{B}
$$

Four numbers describe it:

| Quantity | Definition | ChemEx name |
| --- | --- | --- |
| Exchange rate | \(k_{ex} = k_{AB} + k_{BA}\) | `KEX_AB` |
| Minor-state population | \(p_B = k_{AB}/k_{ex}\), with \(p_A = 1 - p_B\) | `PB` |
| Chemical shift difference | \(\Delta\varpi = \varpi_B - \varpi_A\), in ppm | `DW_AB` |
| Major-state shift | \(\varpi_A\), in ppm | `CS_A` |

The forward and reverse rates follow from the first two: \(k_{AB} = k_{ex}\,p_B\) and \(k_{BA} = k_{ex}\,(1 - p_B)\). The lifetime of the minor state is \(\tau_B = 1/k_{BA}\).

In angular frequency, \(\Delta\omega = 2\pi\,\Delta\varpi\,\nu_0\), where \(\nu_0\) is the Larmor frequency of the nucleus in MHz and Δϖ is in ppm, giving rad/s. resoFlow and ChemEx report Δϖ in ppm, which is independent of the field.

## Exchange regimes

The effect of exchange on the spectrum depends on how kex compares with |Δω| (in rad/s):

| Regime | Condition | What the spectrum shows |
| --- | --- | --- |
| Slow | \(k_{ex} \ll \lvert\Delta\omega\rvert\) | Separate peaks for A and B; the minor peak is often invisible because pB is small |
| Intermediate | \(k_{ex} \approx \lvert\Delta\omega\rvert\) | Broadened peaks, sometimes beyond detection |
| Fast | \(k_{ex} \gg \lvert\Delta\omega\rvert\) | One population-weighted peak, broadened by an exchange contribution Rex |

Because Δω scales with the static field, the same process can be slower relative to Δω at higher field. Measurements at two or more fields therefore separate kex, pB and Δϖ better than one.

## What each experiment sees

| Experiment | Typical kex window | Typical pB | Gives the sign of Δϖ | In resoFlow |
| --- | --- | --- | --- | --- |
| CEST, D-CEST | roughly 20–500 s⁻¹ | ≳ 1% | Yes | [CEST analysis](../user-guide/cest-analysis.md) |
| CPMG relaxation dispersion | roughly 100–3000 s⁻¹ | ≳ 0.5% | No | [CPMG analysis](../user-guide/cpmg-analysis.md) |
| R1ρ relaxation dispersion | faster processes | ≳ 0.5% | Partly | Not supported |

These windows are approximate and depend on Δϖ, the field and the experiment settings. Where they overlap, combining CEST and CPMG constrains the fit better than either alone. See [Combined exchange analysis](../user-guide/exchange-analysis.md).

## Beyond two states

Some systems need three or more states: two minor states exchanging with A, or a chain A ⇌ B ⇌ C. ChemEx supports these, along with binding and temperature-dependent models. More states means more parameters, so a three-state fit needs more data and stronger evidence. See [How ChemEx models the data](chemex-models.md).

## Further reading

- Palmer, A. G. (2004) NMR characterization of the dynamics of biomacromolecules. *Chem. Rev.* **104**, 3623–3640.
- Kleckner, I. R. & Foster, M. P. (2011) An introduction to NMR-based approaches for measuring protein dynamics. *Biochim. Biophys. Acta* **1814**, 942–968.
- Sekhar, A. & Kay, L. E. (2013) NMR paves the way for atomic level descriptions of sparsely populated, transiently formed biomolecular conformers. *PNAS* **110**, 12867–12874.
