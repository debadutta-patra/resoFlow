# Experiments

resoFlow supports 29 experiment modules: 9 CEST and D-CEST, 18 CPMG and 2 relaxation modules. The module tells ChemEx which pulse sequence to simulate, so it must match the experiment you recorded.

!!! tip "Choosing a module"
    Match the module to your pulse program, not just the nucleus. In-phase, TROSY, anti-phase and multiple-quantum versions of the same experiment relax differently during the delay. If in doubt, check the ChemEx page linked from each module.

## CEST and D-CEST

| Module | Name | Probe | Observed | Residue key |
| --- | --- | --- | --- | --- |
| [`cest_15n`](cest_15n.md) | 15N CEST | 15N | 15N | `G2N` |
| [`cest_15n_cw`](cest_15n_cw.md) | 15N Continuous-Wave Decoupling CEST | 15N | 15N | `G2N` |
| [`cest_15n_tr`](cest_15n_tr.md) | 15N TROSY CEST | 15N | 15N | `G2N-HN` |
| [`cest_13c`](cest_13c.md) | 13C In-Phase CEST | 13C | 13C | `G2C` |
| [`cest_1hn_ap`](cest_1hn_ap.md) | 1HN Anti-Phase CEST | 1HN | 1H | `G2HN-N` |
| [`cest_1hn_ip_ap`](cest_1hn_ip_ap.md) | 1HN IP/AP CEST | 1HN | 1H | `G2HN-N` |
| [`cest_ch3_1h_ip_ap`](cest_ch3_1h_ip_ap.md) | CH3 1H IP/AP CEST | 13CH3 | 1H | `L3HD1-CD1` |
| [`dcest_15n`](dcest_15n.md) | 15N D-CEST (DANTE) | 15N | 15N | `G2N` |
| [`dcest_13c`](dcest_13c.md) | 13C D-CEST (DANTE) | 13C | 13C | `G2C` |

## CPMG

| Module | Name | Probe | Observed | Residue key |
| --- | --- | --- | --- | --- |
| [`cpmg_15n_rc`](cpmg_15n_rc.md) | 15N Relaxation-Compensated CPMG | 15N | 15N | `G2N-HN` |
| [`cpmg_15n_ip`](cpmg_15n_ip.md) | 15N In-Phase CPMG | 15N | 15N | `G2N` |
| [`cpmg_15n_ip_0013`](cpmg_15n_ip_0013.md) | 15N In-Phase CPMG (0013) | 15N | 15N | `G2N` |
| [`cpmg_15n_tr`](cpmg_15n_tr.md) | 15N TROSY CPMG | 15N | 15N | `G2N-HN` |
| [`cpmg_15n_tr_0013`](cpmg_15n_tr_0013.md) | 15N TROSY CPMG (0013) | 15N | 15N | `G2N-HN` |
| [`cpmg_1hn_ap`](cpmg_1hn_ap.md) | 1HN Anti-Phase CPMG | 1HN | 1H | `G2HN-N` |
| [`cpmg_1hn_ap_0013`](cpmg_1hn_ap_0013.md) | 1HN Anti-Phase CPMG (0013) | 1HN | 1H | `G2HN-N` |
| [`cpmg_ch3_mq`](cpmg_ch3_mq.md) | CH3 Multiple-Quantum CPMG | 13CH3 | 13C | `L3CD1-HD1` |
| [`cpmg_ch3_13c_h2c`](cpmg_ch3_13c_h2c.md) | CH3 13C H2C CPMG | 13CH3 | 13C | `L3CD1-HD1` |
| [`cpmg_ch3_13c_h2c_0013`](cpmg_ch3_13c_h2c_0013.md) | CH3 13C H2C CPMG (0013) | 13CH3 | 13C | `L3CD1-HD1` |
| [`cpmg_13c_ip`](cpmg_13c_ip.md) | 13C In-Phase CPMG | 13C | 13C | `G2C` |
| [`cpmg_13co_ap`](cpmg_13co_ap.md) | 13CO Anti-Phase CPMG | 13CO | 13C | `G2C` |
| [`cpmg_hn_dq_zq`](cpmg_hn_dq_zq.md) | 15N-1H DQ/ZQ CPMG | 15N-1H | 15N | `G2N-HN` |
| [`cpmg_ch3_1h_sq`](cpmg_ch3_1h_sq.md) | CH3 1H Single-Quantum CPMG | 13CH3 | 1H | `L3HD1-CD1` |
| [`cpmg_ch3_1h_dq`](cpmg_ch3_1h_dq.md) | CH3 1H Double-Quantum CPMG | 13CH3 | 1H | `L3HD1-CD1` |
| [`cpmg_ch3_1h_tq`](cpmg_ch3_1h_tq.md) | CH3 1H Triple-Quantum CPMG | 13CH3 | 1H | `L3HD1-CD1` |
| [`cpmg_ch3_1h_tq_diff`](cpmg_ch3_1h_tq_diff.md) | CH3 1H Triple-Quantum Diffusion CPMG | 13CH3 | 1H | `L3HD1-CD1` |
| [`cpmg_chd2_1h_ap`](cpmg_chd2_1h_ap.md) | 13CHD2 1H Anti-Phase CPMG | 13CHD2 | 1H | `L3HD1-CD1` |

## Relaxation

| Module | Name | Probe | Observed | Residue key |
| --- | --- | --- | --- | --- |
| [`relaxation_nz`](relaxation_nz.md) | Longitudinal 15N (Nz) Relaxation | 15N | 15N | `G2N` |
| [`relaxation_hznz`](relaxation_hznz.md) | Longitudinal 1H-15N (HzNz) Relaxation | 15N | 15N | `G2N-HN` |

`cpmg_15n_rc` is resoFlow's own module, added to ChemEx as a plugin. All others are part of ChemEx.
