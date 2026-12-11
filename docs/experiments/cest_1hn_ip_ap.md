# 1HN IP/AP CEST

`cest_1hn_ip_ap` · CEST · probe 1HN

In-phase/anti-phase 1H-15N CEST experiment with exchange-induced cross-relaxation.

## Properties

| Property | Value |
| --- | --- |
| Family | CEST |
| Observed nucleus | 1H |
| Default carrier | 8.5 ppm (¹H) |
| Expected shift range | 6.0–11.5 ppm |
| Δϖ warning threshold | 3.0 ppm |
| Residue key format | Two-spin 1H–15N (in-phase/anti-phase), for example `G2HN-N` |

## In resoFlow

Choose this module on the **Experiments** page of a [CEST analysis](../user-guide/cest-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

resoFlow warns when a starting or fitted |Δϖ| exceeds 3.0 ppm, which usually means a mis-pick or a wrong carrier.

## Variants and options

- `eta_block`: an option of this module; see the ChemEx page for its meaning.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cest_1hn_ip_ap in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cest_1hn_ip_ap.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
