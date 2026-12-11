# 15N Relaxation-Compensated CPMG

`cpmg_15n_rc` · CPMG · probe 15N

Relaxation-compensated 15N CPMG experiment (two CPMG blocks with central P-element).

!!! info "resoFlow plugin"
    This module ships with resoFlow. Its documentation is below rather than on the ChemEx site.

## Properties

| Property | Value |
| --- | --- |
| Family | CPMG |
| Observed nucleus | 15N |
| Default carrier | 117.0 ppm (¹⁵N) |
| Residue key format | Two-spin 15N–1H (TROSY-style), for example `G2N-HN` |

## In resoFlow

Choose this module on the **Experiments** page of a [CPMG analysis](../user-guide/cpmg-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md).

## About this module

`cpmg_15n_rc` is resoFlow's own ChemEx plugin; it is not part of ChemEx. It models the relaxation-compensated 15N CPMG experiment of the Bruker pulse program `hsqcrexetf3gpsitc3d`: two CPMG blocks of equal duration separated by a central P-element that interconverts anti-phase and in-phase 15N magnetisation, so the measured rate is the average of the two whatever the CPMG frequency.

| Setting | Meaning | Pulse program |
| --- | --- | --- |
| `time_t2` | Total CPMG relaxation delay (s) | `d20` |
| `carrier` | 15N carrier position (ppm) | |
| `pw90` | 15N 90° pulse width at the CPMG power level (s): half of `p30` | `pl23` |
| `ncyc_max` | Largest `ncyc` of the list, equal to RF_max × `time_t2`; sets the length of the R1 compensation delay | |
| `taub` | 1/(4 J_NH) delay of the P-element (s), default 2.68 ms | `d25` |

The pulse program rounds each cycle count down to an even number, and the module does the same: an odd `ncyc` loses one pulse pair. A correctly acquired list contains only multiples of 2/`d20`, so the rounding then changes nothing. resoFlow drops odd cycle counts for this module when it writes the data files.

### References

- Long, D., Liu, M. & Yang, D. (2008) Accurately probing slow motions on millisecond timescales with a robust NMR relaxation experiment. *J. Am. Chem. Soc.* **130**, 2432–2433.
- Yuwen, T. & Kay, L. E. (2019) Revisiting 1HN CPMG relaxation dispersion experiments: a simple modification can eliminate large artifacts. *J. Biomol. NMR* **73**, 641–650.

!!! note "Generated page"
    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.
