# Glossary

| Term | Meaning |
| --- | --- |
| B0 | Static magnetic field, given as the 1H Larmor frequency in MHz |
| B1 | Strength of the saturation field in a CEST experiment, in Hz |
| Bloch–McConnell equations | Bloch equations for several states coupled by exchange; what ChemEx solves |
| Bootstrap (BS) | Uncertainty estimate from refits of datasets resampled with replacement within each profile |
| Nucleus bootstrap (BSN) | Bootstrap that resamples whole profiles, grouped by nucleus |
| CEST | Chemical exchange saturation transfer: saturating a minor state to detect it through the major state's signal |
| ChemEx | The open-source program that fits exchange data; resoFlow runs it |
| CPMG | Carr–Purcell–Meiboom–Gill pulse train; in relaxation dispersion, used to measure exchange broadening |
| `CS_A` | Chemical shift of state A, in ppm |
| D-CEST | CEST with DANTE pulse trains, which saturate many offsets at once |
| Δϖ, `DW_AB` | Chemical shift difference between states B and A, in ppm |
| Δω | The same difference as an angular frequency, in rad/s |
| Differential evolution (DE) | A stochastic global search used to find a starting point |
| Experiment module | The ChemEx description of one pulse sequence, such as `cest_15n` |
| Grid search | χ² profiled over fixed values of chosen parameters |
| hetNOE | Heteronuclear (1H–15N) Overhauser effect: saturated over unsaturated intensity |
| I0 | Reference intensity: without saturation (CEST) or without the CPMG delay (CPMG) |
| J(ω) | Spectral density function at frequency ω |
| kex, `KEX_AB` | Exchange rate between A and B: kAB + kBA, in s⁻¹ |
| kAB, kBA | Forward and reverse rate constants, in s⁻¹ |
| Kinetic model | ChemEx's description of the states and how they connect, such as `2st` |
| MCMC | Markov chain Monte Carlo: samples the posterior distribution of the parameters |
| Monte Carlo (MC) | Uncertainty estimate from refits of synthetic noisy datasets |
| νCPMG | CPMG frequency: cycles divided by the constant-time delay, in Hz |
| ncyc | Number of CPMG cycles in one plane |
| pA, pB, `PB` | Populations of states A and B; pA + pB = 1 |
| Pick | A position marked on a CEST profile for state A or B |
| R1 | Longitudinal relaxation rate, in s⁻¹ |
| R2 | Transverse relaxation rate, in s⁻¹ |
| R2,0 | Transverse relaxation rate without exchange |
| R2,eff | Effective transverse relaxation rate measured at one νCPMG |
| Reduced χ² | χ² divided by degrees of freedom; near 1 for a good fit with correct errors |
| Results bundle | resoFlow's structured copy of a run's ChemEx output |
| Rex | Exchange contribution to transverse relaxation, in s⁻¹ |
| RSDM | Reduced spectral density mapping |
| Spin-system key | A residue identifier such as `G14N` or `G14N-HN` |
| Step | One fit in a ChemEx method |
| τc | Rotational correlation time, in ns; `TAUC_A` in ChemEx |
| τA, τB | Lifetimes of states A and B: 1/kAB and 1/kBA |
| ViewSpec | The stored description of a structure-viewer view |
