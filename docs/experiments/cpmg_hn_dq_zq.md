# 15N-1H DQ/ZQ CPMG

`cpmg_hn_dq_zq` · CPMG · probe 15N-1H

Double- and zero-quantum 15N-1H CPMG relaxation dispersion experiment.

## Properties

| Property | Value |
| --- | --- |
| Family | CPMG |
| Observed nucleus | 15N |
| Default carrier | 117.0 ppm (¹⁵N) |
| Residue key format | Two-spin 15N–1H (TROSY-style), for example `G2N-HN` |

## In resoFlow

Choose this module on the **Experiments** page of a [CPMG analysis](../user-guide/cpmg-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

## Variants and options

- `dq_flg`: selects the double-quantum or the zero-quantum version of the experiment.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cpmg_hn_dq_zq in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cpmg_hn_dq_zq.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
