# CH3 1H IP/AP CEST

`cest_ch3_1h_ip_ap` · CEST · probe 13CH3

In-phase/anti-phase 1H CEST experiment for 13CH3 methyl side-chains.

## Properties

| Property | Value |
| --- | --- |
| Family | CEST |
| Observed nucleus | 1H |
| Default carrier | 1.0 ppm (¹H) |
| Expected shift range | -0.5–4.0 ppm |
| Δϖ warning threshold | 3.0 ppm |
| Residue key format | Methyl 1H in-phase/anti-phase, for example `L3HD1-CD1` |

## In resoFlow

Choose this module on the **Experiments** page of a [CEST analysis](../user-guide/cest-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

resoFlow warns when a starting or fitted |Δϖ| exceeds 3.0 ppm, which usually means a mis-pick or a wrong carrier.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cest_ch3_1h_ip_ap in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cest_ch3_1h_ip_ap.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
