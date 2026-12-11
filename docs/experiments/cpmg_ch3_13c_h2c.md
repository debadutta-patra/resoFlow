# CH3 13C H2C CPMG

`cpmg_ch3_13c_h2c` · CPMG · probe 13CH3

CH3 13C H2C CPMG relaxation dispersion experiment.

## Properties

| Property | Value |
| --- | --- |
| Family | CPMG |
| Observed nucleus | 13C |
| Default carrier | 20.0 ppm (¹³C) |
| Residue key format | Methyl 13C–1H multiple-quantum, for example `L3CD1-HD1` |

## In resoFlow

Choose this module on the **Experiments** page of a [CPMG analysis](../user-guide/cpmg-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

## Variants and options

- Phase-cycle variant `0013`: use [`cpmg_ch3_13c_h2c_0013`](cpmg_ch3_13c_h2c_0013.md) if your pulse sequence uses the 0013 phase cycle.

## Settings

The experiment settings, their meaning and the expected data are documented by ChemEx: [cpmg_ch3_13c_h2c in the ChemEx documentation](https://chemex.readthedocs.io/en/latest/experiments/cpmg_ch3_13c_h2c.html).

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
