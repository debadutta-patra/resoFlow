# 15N In-Phase CPMG

`cpmg_15n_ip` · CPMG · probe 15N

In-phase 15N CPMG relaxation dispersion experiment.

## Properties

| Property | Value |
| --- | --- |
| Family | CPMG |
| Observed nucleus | 15N |
| Default carrier | 117.0 ppm (¹⁵N) |
| Residue key format | Single-spin 15N, for example `G2N` |

## In resoFlow

Choose this module on the **Experiments** page of a [CPMG analysis](../user-guide/cpmg-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

## Variants and options

- Phase-cycle variant `0013`: use [`cpmg_15n_ip_0013`](cpmg_15n_ip_0013.md) if your pulse sequence uses the 0013 phase cycle.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cpmg_15n_ip in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cpmg_15n_ip.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
