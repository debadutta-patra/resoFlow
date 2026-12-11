# How ChemEx models the data

resoFlow does not fit exchange data itself. It prepares the inputs, runs [ChemEx](https://github.com/gbouvignies/ChemEx) and reads the output. This page explains what ChemEx computes and how its parameters are named, so the Parameters and Methods tabs make sense.

resoFlow currently runs ChemEx **2026.9.2** as a Python library in a separate process.

## Bloch–McConnell equations

ChemEx describes the magnetisation of each state with the Bloch equations (precession, relaxation, pulses) and couples the states with exchange terms. For two states and one magnetisation component, the coupled equations have the form

$$
\frac{d}{dt}
\begin{pmatrix} M_A \\ M_B \end{pmatrix}
=
\begin{pmatrix}
-i\omega_A - R_A - k_{AB} & k_{BA} \\
k_{AB} & -i\omega_B - R_B - k_{BA}
\end{pmatrix}
\begin{pmatrix} M_A \\ M_B \end{pmatrix}
$$

ChemEx builds the full version of this matrix for the spin system and pulse sequence of each experiment, including pulses, delays, decoupling and B1 inhomogeneity where relevant, and propagates it numerically. Because nothing is approximated, the same model works in slow, intermediate and fast exchange.

## One experiment file per dataset

Each spectrum becomes one ChemEx **experiment**: an experiment file naming the module (for example `cest_15n`), its settings (delays, carrier, B1 or pulse widths, temperature, B0) and a data file per residue. The module determines the pulse sequence ChemEx simulates, so it must match the experiment you recorded. See [Experiments](../experiments/index.md).

## Kinetic models

The kinetic model sets the states and how they connect. resoFlow offers every model ChemEx provides:

| Family | Models | Notes |
| --- | --- | --- |
| One state | `1st` | No exchange |
| Two states | `2st` | The default |
| Three or more states | `3st`, `4st`, `5st`, `6st`; `3st_linear`, `3st_triangle`, `3st_fork`, `4st_fork` | Different connectivities between states |
| Binding | `2st_binding`, `3st_binding_cs`, `3st_binding_if`, `3st_double_binding`, `3st_binding_partner_2st`, `4st_binding_3_bound_states`, `4st_binding_partner_2st` | Rates and populations from concentrations and binding constants, such as `KD` and `KOFF` |
| Oligomerisation | `2st_monomer_dimer`, `2st_monomer_trimer`, `2st_monomer_tetramer`, `3st_monomer_dimer_trimer`, `3st_monomer_dimer_tetramer` | Concentration-dependent populations |
| Temperature dependence | `2st_eyring`, `3st_eyring`, `4st_eyring`; `2st_hd`, `4st_hd`; `.tc` variants such as `2st.tc` | Rates or shifts as functions of temperature |
| Other | `2st_rs` | See the ChemEx documentation |

The `.tc` variants make chemical shifts linear in temperature, \(\varpi = \varpi_0 + (T - T_{ref})\,\varpi_1\), with parameters `CS0_A`, `CS1_A`, `DW0_AX` and `DW1_AX`. The obsolete names `DWP`/`DWM` are rejected; resoFlow converts them when you import an old file.

For each model's exact parameters, see the [ChemEx documentation](https://chemex.readthedocs.io/).

## Parameter names

ChemEx names parameters by quantity and state:

| Name | Meaning | Unit |
| --- | --- | --- |
| `PB`, `PC` | Population of state B, C | fraction |
| `KEX_AB`, `KEX_AC`, `KEX_BC` | Exchange rate between two states | s⁻¹ |
| `CS_A` | Chemical shift of state A | ppm |
| `DW_AB`, `DW_AC` | Shift difference from A to B, to C | ppm |
| `R1_A`, `R2_A` | Longitudinal and transverse relaxation of state A | s⁻¹ |
| `R1_B`, `R2_B` | Relaxation of state B; by default constrained to equal state A | s⁻¹ |
| `TAUC_A` | Rotational correlation time, used to seed relaxation estimates | ns |

`PA`, `KAB`, `KBA` and similar are derived from the parameters above and cannot be set directly.

### Defaults in ChemEx 2026.9.2

When a parameter is not set in the parameter file, ChemEx uses its default:

| Parameter | Default | Bounds | Default role |
| --- | --- | --- | --- |
| `PB` (two-state) | 0.05 | [0, 1] | fit |
| `PC` (three-state) | 0.02 | [0, 1] | fit |
| `KEX_*` | 200 | [0, 10⁶] | fit |
| `TAUC_A` | 4.0 | [0, 1000] | fix |
| `CS_A` | 0.0 | [−100, 300] | fix |
| `DW_AB`, `DW_AC` | 0.0 | [−100, 100] | fit |
| `R1_A` | 1.5 | [0, 1000] | fix |
| `R2_A` | 10.0 | [0, 1000] | fix |
| `R1_B`, `R2_B` | `= [R1_A]`, `= [R2_A]` | | constrained |

`CS_A` at 0 ppm and `DW_AB` at 0 ppm are poor starting points, which is why resoFlow seeds them from peak positions, picks and profiles. See [Choosing starting values and bounds](starting-values-and-bounds.md).

## Methods

A ChemEx **method** is a list of steps. Each step chooses residues, sets each parameter to fit, fix or constrain, optionally runs a grid or differential-evolution search, and optionally runs statistics. Values carry over from one step to the next. resoFlow's [Methods tab](../user-guide/methods.md) edits this file; its grammar is in [Method TOML](../reference/method-toml.md).

## What resoFlow adds around ChemEx

- Builds experiment and data files from fitted spectra, with plane masks and plane lists.
- Seeds starting values from peak positions, CEST picks, profiles and dispersion amplitudes.
- Runs fits in a separate process, optionally in a container, and lets you cancel them.
- Reads ChemEx's output once into a results bundle and resolves which uncertainty to report.
- Adds derived kinetics, scientific checks, reports, archives and structure mapping.
- Ships one extra experiment module, `cpmg_15n_rc`. See [cpmg_15n_rc](../experiments/cpmg_15n_rc.md).

The guiding rule is that a fit in resoFlow should give the same numbers as the same files run through ChemEx directly.
