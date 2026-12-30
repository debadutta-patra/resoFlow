---
title: resoFlow
description: Self-hosted web platform for NMR relaxation and chemical exchange analysis with ChemEx.
---

# resoFlow

resoFlow is a self-hosted web application for analysing NMR relaxation and chemical exchange data. It takes processed spectra from peak fitting through to [ChemEx](https://github.com/gbouvignies/ChemEx) fits of CPMG relaxation dispersion and CEST data, and then to uncertainty analysis, structure mapping and publication-ready reports.

Current release: **2026.12.0**. See the [changelog](reference/changelog.md) for what changed and what a version means for reproducibility.

In an installed deployment these pages ship inside the web interface at `/docs`, so they are readable on a machine with no internet access.

![Results of a CEST analysis: kinetics cards, residue table and the fitted profiles of one residue at two B1 fields](assets/screens/home-hero-light.png#only-light)
![Results of a CEST analysis: kinetics cards, residue table and the fitted profiles of one residue at two B1 fields](assets/screens/home-hero-dark.png#only-dark)

The CEST and CPMG data in the pictures of this documentation are published ([Patra et al., 2025](https://doi.org/10.1021/jacs.5c02057)).

## What it does

| Stage | What resoFlow provides |
| --- | --- |
| Spectra | Projects that hold Bruker `pdata` or NMRPipe `.ft2` pseudo-3D spectra, with B0 read from the file |
| Peak fitting | Cluster-based lineshape fitting (Gaussian, Lorentzian, pseudo-Voigt, Voigt, PV×PV) across every plane |
| Relaxation | R1, R2 and heteronuclear NOE fits with a choice of noise model and uncertainty method |
| Spectral density mapping | J(0), J(ωN) and J(0.87ωH) from single-field R1, R2 and hetNOE |
| Chemical exchange | ChemEx fits of CPMG, CEST, D-CEST, or combined CEST + CPMG data, with a visual method editor |
| Uncertainty | Grid search, Monte Carlo, bootstrap and MCMC, with a fixed rule for which uncertainty is reported |
| Results | Per-residue tables and plots, derived kinetics, structure mapping, PDF reports and a reproducible archive |

## Where to start

<div class="grid cards" markdown>

-   **I want to analyse data**

    ---

    Install resoFlow on a workstation, then follow a walkthrough with your own spectra.

    [:octicons-arrow-right-24: Get started](get-started/index.md)

-   **I want to understand the method**

    ---

    What chemical exchange is, what CPMG and CEST measure, and how ChemEx fits them.

    [:octicons-arrow-right-24: Concepts](concepts/index.md)

-   **I install and maintain it**

    ---

    Platform-specific installation, updates, backups and troubleshooting.

    [:octicons-arrow-right-24: Administration](administration/index.md)

-   **I want to contribute**

    ---

    Architecture, conventions, the TOML contract and how to add an experiment.

    [:octicons-arrow-right-24: Developer](developer/index.md)

</div>

## Citing resoFlow

If resoFlow contributes to published work, cite resoFlow and ChemEx. See [Citing resoFlow](reference/citing.md).

## Licence

resoFlow is free software under the GNU General Public License v3.0 or later. See [Licence](reference/license.md).
