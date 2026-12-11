# 15N Continuous-Wave Decoupling CEST

`cest_15n_cw` · CEST · probe 15N

15N CEST experiment with 1H continuous-wave decoupling during relaxation.

## Properties

| Property | Value |
| --- | --- |
| Family | CEST |
| Observed nucleus | 15N |
| Default carrier | 117.0 ppm (¹⁵N) |
| Expected shift range | 100.0–135.0 ppm |
| Δϖ warning threshold | 15.0 ppm |
| Residue key format | Single-spin 15N, for example `G2N` |

## In resoFlow

Choose this module on the **Experiments** page of a [CEST analysis](../user-guide/cest-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

resoFlow warns when a starting or fitted |Δϖ| exceeds 15.0 ppm, which usually means a mis-pick or a wrong carrier.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cest_15n_cw in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cest_15n_cw.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
