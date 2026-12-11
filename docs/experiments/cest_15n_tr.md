# 15N TROSY CEST

`cest_15n_tr` · CEST · probe 15N

TROSY-based 15N CEST experiment for large macromolecules (>30 kDa).

## Properties

| Property | Value |
| --- | --- |
| Family | CEST |
| Observed nucleus | 15N |
| Default carrier | 117.0 ppm (¹⁵N) |
| Expected shift range | 100.0–135.0 ppm |
| Δϖ warning threshold | 15.0 ppm |
| Residue key format | Two-spin 15N–1H (TROSY-style), for example `G2N-HN` |

## In resoFlow

Choose this module on the **Experiments** page of a [CEST analysis](../user-guide/cest-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

resoFlow warns when a starting or fitted |Δϖ| exceeds 15.0 ppm, which usually means a mis-pick or a wrong carrier.

## Variants and options

- `antitrosy`: set to true when the experiment selects the anti-TROSY component instead of the TROSY component.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cest_15n_tr in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cest_15n_tr.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
