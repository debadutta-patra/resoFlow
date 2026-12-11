# CEST and D-CEST

Chemical exchange saturation transfer (CEST) detects a sparsely populated state by saturating it. A weak radio-frequency field is applied at one offset at a time; when it hits the minor state's resonance, the saturation is carried to the major state by exchange, and the major-state signal drops. Sweeping the offset traces a **CEST profile** with a large dip at the major state and a small dip at the minor state.

## The measurement

Each plane of the pseudo-3D spectrum is recorded after a saturation period of length \(T\) (typically 0.2–0.6 s) with a weak B1 field (typically 5–50 Hz) at one offset. Reference planes are recorded without saturation; resoFlow treats offsets below −10 kHz as reference planes. The profile plots \(I/I_0\) against offset.

| Feature of the profile | What it reports |
| --- | --- |
| Major dip position | \(\varpi_A\) (`CS_A`) |
| Minor dip position | \(\varpi_B = \varpi_A + \Delta\varpi\), so the sign of Δϖ is direct |
| Minor dip depth and width | pB, kex and the relaxation rates of B |
| Baseline far from the dips | Longitudinal relaxation R1 during \(T\) |

## Why several B1 fields

At low B1 the minor dip is narrow and sensitive to the minor state's linewidth. At higher B1 it broadens and its depth depends more on the exchange rate. Profiles at two or more B1 fields therefore separate kex from pB much better than one. resoFlow's scientific checks note when `PB` or `KEX_AB` are fitted globally from a single B1 field.

The B1 strength must be known accurately. ChemEx can model B1 inhomogeneity; check the experiment settings for your module.

## Sensitivity window

CEST works best for slow exchange, roughly kex from 20 to 500 s⁻¹, with pB of about 1% or more. In faster exchange the minor dip broadens into the major dip and the profile looks like a single broadened dip. The one-state fit in Pick CEST is built to catch this: a profile with a hidden minor state forces the one-state fit to broaden its dip, which shows up as an unusually high R2.

## D-CEST

D-CEST replaces continuous-wave saturation with a DANTE pulse train. This saturates many offsets at once, so a profile covering a wide range of offsets can be recorded much faster. resoFlow supports `dcest_15n` and `dcest_13c`. Fitting works the same way.

## CEST and other nuclei

The same idea applies to 13C, 1H and methyl groups. resoFlow offers in-phase 15N (`cest_15n`), 15N with CW decoupling (`cest_15n_cw`), TROSY 15N (`cest_15n_tr`), 13C (`cest_13c`), amide 1H (`cest_1hn_ap`, `cest_1hn_ip_ap`) and methyl 1H (`cest_ch3_1h_ip_ap`). See [Experiments](../experiments/index.md).

## Practical points

- **Pick both dips.** The A and B picks are the starting values for `CS_A` and `DW_AB`. A fit that starts with `DW_AB` far from the true value can settle in the wrong minimum.
- **Mask artefacts, not data.** Plane and offset masks apply to every residue of that B1 experiment. Use them for artefacts such as solvent or decoupling sidebands, not to remove inconvenient points.
- **Tie or share the minor-state relaxation.** R2 of state B is poorly determined residue by residue. Tying `R2_B` to `R2_A`, or fitting one global `R2_B`, is common practice.

## Further reading

- Vallurupalli, P., Bouvignies, G. & Kay, L. E. (2012) Studying "invisible" excited protein states in slow exchange with a major state conformation. *J. Am. Chem. Soc.* **134**, 8148–8161.
- Bouvignies, G. & Kay, L. E. (2012) A 2D 13C-CEST experiment for studying slowly exchanging protein systems using methyl probes. *J. Biomol. NMR* **53**, 303–310.
- Yuwen, T., Kay, L. E. & Bouvignies, G. (2018) Dramatic decrease in CEST measurement times using multi-site excitation. *ChemPhysChem* **19**, 1707–1710.
