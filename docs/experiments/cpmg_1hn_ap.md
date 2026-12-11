# 1HN Anti-Phase CPMG

`cpmg_1hn_ap` · CPMG · probe 1HN

Anti-phase 1H-15N CPMG relaxation dispersion experiment.

## Properties

| Property | Value |
| --- | --- |
| Family | CPMG |
| Observed nucleus | 1H |
| Default carrier | 8.5 ppm (¹H) |
| Residue key format | Two-spin 1H–15N (in-phase/anti-phase), for example `G2HN-N` |

## In resoFlow

Choose this module on the **Experiments** page of a [CPMG analysis](../user-guide/cpmg-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

## Variants and options

- Phase-cycle variant `0013`: use [`cpmg_1hn_ap_0013`](cpmg_1hn_ap_0013.md) if your pulse sequence uses the 0013 phase cycle.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cpmg_1hn_ap in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cpmg_1hn_ap.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
