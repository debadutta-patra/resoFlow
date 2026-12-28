# Citing resoFlow

If resoFlow contributes to published work, cite resoFlow and ChemEx, and the papers describing the experiments and methods you used. Give the version you actually ran: a fit is reproducible only if the software behind it is identified.

## resoFlow

There is no journal article about resoFlow yet, so cite the software itself. Cite the **version you ran**, not the project without one — the numbers in a fit depend on it.

> Patra, D. (2026). *resoFlow: a self-hosted platform for NMR relaxation and chemical exchange analysis* (Version 2026.12.0) [Computer software]. https://github.com/debadutta-patra/resoFlow

BibTeX:

```bibtex
@software{resoflow2026,
  author  = {Patra, Debadutta},
  title   = {{resoFlow}: a self-hosted platform for {NMR} relaxation and chemical exchange analysis},
  year    = {2026},
  version = {2026.12.0},
  url     = {https://github.com/debadutta-patra/resoFlow},
  note    = {GNU General Public License v3.0 or later}
}
```

The current release is **2026.12.0**. GitHub reads the repository's [CITATION.cff](https://github.com/debadutta-patra/resoFlow/blob/main/CITATION.cff) and offers it as "Cite this repository"; the file and this page are checked against each other and against the changelog, so they cannot drift.

### Find the exact version and commit

Three places record what ran:

- The PDF report, under *Provenance & Acquisition Metadata* — resoFlow version and commit, if known, and ChemEx version.
- **Run Provenance & Execution Details** on the analysis's Results page — ChemEx version, execution date, command and random seeds.
- `chemex_output/run_info/run.toml` in the reproducible archive — the same, as ChemEx recorded it.

Quote the resoFlow commit alongside the version when a fit was made from a build that is not a tagged release.

### If you need a citable DOI

A DOI needs a deposit. If you require one, mint a Zenodo DOI for the release tag and cite that instead; once it exists, it belongs on this page and in `CITATION.cff`. Do not cite the repository URL as if it were a DOI.

## ChemEx

All exchange fits are performed by ChemEx: resoFlow writes ChemEx's method and parameter files, runs it, and reads its output unchanged. Cite ChemEx as its authors ask in the [ChemEx repository](https://github.com/gbouvignies/ChemEx), and give the ChemEx version recorded with your run — currently **2026.9.2**.

## Methods and experiments

- The experiment modules you used: each [experiment page](../experiments/index.md) links to ChemEx's documentation, which lists the original papers.
- `cpmg_15n_rc`: Long, Liu & Yang (2008) *J. Am. Chem. Soc.* **130**, 2432–2433, and Yuwen & Kay (2019) *J. Biomol. NMR* **73**, 641–650.
- Spectral density mapping: Farrow et al. (1995) *J. Biomol. NMR* **6**, 153–162; for τm, Lefèvre et al. (1996) *Biochemistry* **35**, 2674–2686.
- MCMC: Foreman-Mackey et al. (2013) *PASP* **125**, 306–312, if you report MCMC intervals.
- The kinetic model and fitting strategy: [How ChemEx models the data](../concepts/chemex-models.md) names the model each result came from.

## What to report

See the publication checklist in [Reproducibility and provenance](../concepts/reproducibility.md#checklist-for-a-publication).
