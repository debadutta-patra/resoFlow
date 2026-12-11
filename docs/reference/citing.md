# Citing resoFlow

If resoFlow contributes to published work, please cite both resoFlow and ChemEx, and the papers describing the experiments and methods you used.

## resoFlow

<!-- TODO(docs): replace with the resoFlow paper or a Zenodo DOI once available. -->

> Patra, D. resoFlow: a self-hosted platform for NMR relaxation and chemical exchange analysis. https://github.com/debadutta-patra/resoFlow

Include the resoFlow version or commit shown in **Run Provenance & Execution Details**.

## ChemEx

All exchange fits are performed by ChemEx. Cite it as its authors request in the [ChemEx repository](https://github.com/gbouvignies/ChemEx), and give the ChemEx version recorded with your run (currently 2026.9.2).

## Methods and experiments

- The experiment modules you used: each [experiment page](../experiments/index.md) links to ChemEx's documentation, which lists the original papers.
- `cpmg_15n_rc`: Long, Liu & Yang (2008) *J. Am. Chem. Soc.* **130**, 2432–2433, and Yuwen & Kay (2019) *J. Biomol. NMR* **73**, 641–650.
- Spectral density mapping: Farrow et al. (1995) *J. Biomol. NMR* **6**, 153–162; for τm, Lefèvre et al. (1996) *Biochemistry* **35**, 2674–2686.
- MCMC: Foreman-Mackey et al. (2013) *PASP* **125**, 306–312, if you report MCMC intervals.

## What to report

See the publication checklist in [Reproducibility and provenance](../concepts/reproducibility.md#checklist-for-a-publication).
