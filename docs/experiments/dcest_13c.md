# 13C D-CEST (DANTE)

`dcest_13c` · CEST · probe 13C

D-CEST 13C experiment using DANTE pulse trains.

## Properties

| Property | Value |
| --- | --- |
| Family | CEST |
| Observed nucleus | 13C |
| Default carrier | 40.0 ppm (¹³C) |
| Expected shift range | 0.0–220.0 ppm |
| Δϖ warning threshold | 20.0 ppm |
| Residue key format | Single-spin 13C, for example `G2C` |

## In resoFlow

Choose this module on the **Experiments** page of a [CEST analysis](../user-guide/cest-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

resoFlow warns when a starting or fitted |Δϖ| exceeds 20.0 ppm, which usually means a mis-pick or a wrong carrier.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [dcest_13c in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/dcest_13c.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
