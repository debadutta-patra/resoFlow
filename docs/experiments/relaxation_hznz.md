# Longitudinal 1H-15N (HzNz) Relaxation

`relaxation_hznz` · Relaxation · probe 15N

Longitudinal 1H-15N two-spin order (HzNz) relaxation experiment.

## Properties

| Property | Value |
| --- | --- |
| Family | Relaxation |
| Observed nucleus | 15N |
| Default carrier | 117.0 ppm (¹⁵N) |
| Residue key format | Two-spin 15N–1H (TROSY-style), for example `G2N-HN` |

## In resoFlow

This module is listed in resoFlow's module registry. resoFlow's own [R1, R2 and hetNOE analyses](../user-guide/relaxation.md) fit relaxation directly and do not use it.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [relaxation_hznz in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/relaxation_hznz.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
