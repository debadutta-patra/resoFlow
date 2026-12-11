# Relaxation and spectral density theory

Reduced spectral density mapping (RSDM) turns three relaxation measurements per residue at one static field, R1, R2 and the heteronuclear NOE, into three values of the spectral density function J(ω). It makes no assumption about the form of the motion, which is why it is a useful first look before model-free analysis.

This page explains the parts of resoFlow's implementation that affect interpretation. For running the analysis, see [Spectral density mapping](../user-guide/spectral-density-mapping.md).

## From rates to spectral densities

For a 15N–1H pair, R1, R2 and the NOE depend on J(ω) at five frequencies: 0, ωN, ωH − ωN, ωH and ωH + ωN. The *reduced* approach assumes J varies slowly at high frequency, so the three high-frequency terms collapse onto a single J(0.87ωH). That leaves three unknowns, J(0), J(ωN) and J(0.87ωH), and three measurements per residue: a linear system solved exactly for each residue (Farrow et al., 1995).

The constants are the N–H bond length `r_NH` and the 15N chemical shift anisotropy `Δσ`. They are the same for every residue, so an error in them shifts every residue the same way.

## Reading the correlation plot

The J(ω_N) vs J(0) plot is the main interpretive tool. **J(0) is on the abscissa**, the conventional orientation: chemical exchange contaminates J(0) alone, so it displaces a residue horizontally.

Two dashed references are drawn, and they answer different questions:

| Reference | What it is |
|---|---|
| **τ_c sweep** | Parametric in τ: J(0) = (2/5)τ and J(ω_N) = (2/5)τ/(1+(ω_Nτ)²). Rises to a maximum at ω_Nτ = 1 and decays after it. It traces where a rigid isotropic rotor of *any* size would sit — residues of one protein do not move along it, since they share a τ_c, but it locates the family in the plane. |
| **Fixed-τ_c line** | J(ω_N) = J(0)/(1+(ω_Nτ_c)²) for this dataset's τ_c, a straight line through the origin. S² is what genuinely differs between residues of one protein, and both spectral densities scale with it, so this is the line residues actually scatter along. |

Residues leave the fixed-τ_c line in two characteristic directions:

- **Displaced along J(0)**, to the right → chemical exchange.
- **Below the line** → fast internal motion on the ps–ns timescale.

## The overall tumbling time

τ_m is determined by the method of Lefèvre, Dayie, Peng & Wagner (1996): fit a least-squares line to the mapped residues,

```
J(ω_N) = α·J(0) + β
```

then substitute the rigid-rotor forms J(0) = (2/5)τ_m and J(ω_N) = (2/5)τ_m/(1+(ω_Nτ_m)²) into it. Clearing denominators gives a cubic,

```
2αω_N²τ_m³ + 5βω_N²τ_m² + 2(α−1)τ_m + 5β = 0
```

whose roots are all reported. The fitted line is drawn on the correlation plot, so the quality of the fit it came from can be judged by eye.

**Which root.** The cubic has up to three real roots and the choice is not automatic. resoFlow takes the root whose implied J(0) = (2/5)τ_m is closest to the dataset's own trimmed-mean J(0) — the answer has to describe the data it was fitted to. That reproduces the published worked example (α = 0.0772, β = 0.2182 ns/rad at 600 MHz → roots −14.4, 0.6, 5.7 ns → τ_m = 5.7 ns), and it also rejects a spurious root that a "take the largest" rule would fall for: a slightly negative α produces a third positive root far outside the data, which on real datasets can be an order of magnitude too long. The reason for the choice is printed alongside the roots.

**On the correlation coefficient.** It is routinely poor — the source paper reports 21.8% for its own data — because the residues crowd into a narrow range of J(0). A weak r does not by itself invalidate τ_m, but resoFlow reports it rather than hiding it, since τ_m is derived from that line alone. A **negative α** is called out explicitly: no rigid rotor can produce a falling J(ω_N) against J(0), so τ_m from such a fit is not well founded.

When the fit cannot be made — fewer than three residues, or no spread in J(0) — resoFlow falls back to the trimmed-mean J(0)/J(ω_N) ratio, and says which method was used.

Points carry **error ellipses**, not crossed error bars. J(0) and J(ω_N) are correlated by construction — they come from the same three measurements through a shared matrix — so independent bars would overstate the plausible region along one diagonal and understate it along the other. The ellipses come from the full 3×3 covariance, which is stored per residue and included in the CSV export.

> **Interpreting J(0).** Base RSDM assumes no chemical exchange. R₁ and the NOE carry no R_ex, so any exchange contribution lands *entirely* on J(0). An elevated J(0) is as consistent with microsecond–millisecond exchange as with slow overall tumbling, and the mapping alone cannot tell you which. This is the single easiest thing to over-interpret in an RSDM result.

## Statistical vs systematic error

Per-residue error bars carry **statistical** uncertainty only, propagated from the R₁, R₂ and NOE errors.

The `r_NH` and `Δσ` choice is **systematic**: it shifts every residue coherently in the same direction. Folding it into per-residue bars would make it look like independent scatter and let it be wrongly averaged down, so it is reported separately as a band on the summary card and in the report.

## What the approximation costs

The reduced approximation collapses J(ω_H−ω_N), J(ω_H) and J(ω_H+ω_N) onto a single J(0.87ω_H). Round-tripping a Lipari–Szabo model through the *full* master equations and back out through RSDM measures the resulting bias. At 600 MHz, over S² ∈ {0.70, 0.85, 0.95}, τ_c ∈ {5, 10, 15} ns and τ_e ∈ {20, 100, 500} ps:

| τ_e | J(0) bias | J(ω_N) bias | J(0.87ω_H) bias |
|---|---|---|---|
| 20 ps | −0.10% to −0.01% | −0.33% to −0.26% | +0.01% |
| 100 ps | −0.13% to −0.01% | −0.47% to −0.29% | +0.07% to +0.28% |
| 500 ps | −0.35% to −0.02% | −1.60% to −0.42% | +0.18% to +0.50% |

The bias is worst for low order parameters and long internal correlation times — where the approximation's assumption that J falls as ω⁻² at high frequency is least true. It is under 2% everywhere in this range, and well below typical experimental error. The table is generated by `test_round_trip_bias_table` in `backend/tests/test_sdm_mapping.py`, which also pins these bounds so the documentation cannot drift from the code.

## The multi-field exchange test

With R1, R2 and hetNOE at two or more fields, the per-field equations stack into one overdetermined system: **3n rows** against **1 + 2n unknowns**, a single field-independent J(0) plus J(ωN) and J(0.87ωH) at each field. resoFlow solves it by generalised least squares, `x̂ = (MᵀWM)⁻¹MᵀWy` with `W = Cov_y⁻¹`.

The residual χ² **is** the exchange test. The n − 1 surplus degrees of freedom are exactly the assumption that J(0) is the same at every field, and because R1 and the NOE carry no Rex, a bad χ² implicates exchange rather than the rest of the model. resoFlow reports a p-value per residue; small values implicate exchange. Repeating a field is refused, because the χ² would then test replicate consistency rather than exchange.


**What the multi-field test cannot see.** n fields leave n − 1 residual degrees of freedom, while n R_ex values would be needed to describe the exchange fully. The shortfall is exactly the **field-independent** component of R_ex — and that component is perfectly degenerate with J(0), so it is absorbed into J(0) rather than reported. A constant exchange contribution present at every field biases J(0) with no warning sign at all. The per-field R₂ residuals resoFlow shows are therefore determined only up to an additive constant: differences between fields are meaningful, absolute values are not.

**On the field dependence of R_ex.** R_ex ∝ B₀² holds only in the fast-exchange limit. resoFlow does not fit R₂ against B₀² with a fixed exponent. The exponent α = ∂ln R_ex/∂ln B₀ is fitted as a free parameter in [0, 2] and reported, because α is itself the diagnostic of the exchange timescale (Millet et al. 2000). Assuming α = 2 when exchange is not fast will misattribute the result.

**α needs three fields, not two.** The power law costs two parameters against n − 1 residual degrees of freedom, so two fields leave the exponent unidentifiable and resoFlow reports none — a number there would be an artefact of the parametrisation. Three fields determine α exactly; four or more overdetermine it and give it an uncertainty. Where α lands on a bound (0 or 2), the value should be read as "at most" or "at least" and no error is quoted.

*Not in scope, noted as future work:* η_xy cross-correlation as an exchange-free R₂ surrogate. It would enter as an additional matrix row with nonzero entries only on J(0) and J(ω_N), but its geometric prefactor carries a P₂(cos θ) convention that must be taken carefully from the literature rather than derived.

## References

- Peng & Wagner (1992) *J Magn Reson* **98**, 308–332; *Biochemistry* **31**, 8571–8586
- Farrow, Zhang, Szabo, Torchia & Kay (1995) *J Biomol NMR* **6**, 153–162
- Lefèvre, Dayie, Peng & Wagner (1996) *Biochemistry* **35**, 2674–2686, [doi:10.1021/bi9526802](https://doi.org/10.1021/bi9526802)
- Kroenke, Loria, Lee, Rance & Palmer (1998) *JACS* **120**, 7905–7915, [doi:10.1021/ja980832l](https://doi.org/10.1021/ja980832l)
- Millet, Loria, Kroenke, Pons & Palmer (2000) *JACS* **122**, 2867–2877, [doi:10.1021/ja993511y](https://doi.org/10.1021/ja993511y)
- Kadeřávek, Zapletal, Rabatinová, Krásný, Sklenář & Žídek (2014) *J Biomol NMR* **58**, 193–207, [doi:10.1007/s10858-014-9816-4](https://doi.org/10.1007/s10858-014-9816-4)
