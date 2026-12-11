# CPMG relaxation dispersion

A CPMG relaxation dispersion experiment measures how much chemical exchange broadens a signal, and how a train of refocusing pulses suppresses that broadening. Fitting the dependence on pulse rate gives kex, pB and |Δϖ|.

## The measurement

During a constant relaxation delay \(T\), a train of 180° pulses refocuses the dephasing caused by exchange. The faster the pulses, the more exchange broadening is removed. Each plane of the pseudo-3D spectrum uses a different number of cycles \(n_{cyc}\):

$$
\nu_{CPMG} = \frac{n_{cyc}}{T}
$$

A reference plane recorded without the delay gives \(I_0\). The effective transverse relaxation rate at each frequency is

$$
R_{2,\mathrm{eff}}(\nu_{CPMG}) = -\frac{1}{T}\,\ln\frac{I(\nu_{CPMG})}{I_0}
$$

A plot of R2,eff against νCPMG is the **dispersion curve**. Without exchange it is flat at R2,0. With exchange it starts higher at low νCPMG and falls towards R2,0 as the pulses outpace the exchange.

## What the curve shape tells you

| Feature | Controlled by |
| --- | --- |
| Height of the drop (Rex) | pA, pB, Δω and kex together |
| Frequency where the curve falls | kex, relative to Δω |
| How the drop grows with field | The exchange regime |

In the fast-exchange limit, at low pulse rates, the exchange contribution is approximately

$$
R_{ex} \approx \frac{p_A\,p_B\,\Delta\omega^2}{k_{ex}}
$$

Here pB and Δω appear only as the product \(p_A p_B \Delta\omega^2\), so one field cannot separate them. resoFlow's **Seed |Δω| from Rex** inverts this formula over a range of assumed kex and pB to suggest starting values. See [CPMG analysis](../user-guide/cpmg-analysis.md#seeding-from-rex).

ChemEx does not use the approximation for fitting. It calculates the full evolution of the magnetisation through the pulse sequence (see [How ChemEx models the data](chemex-models.md)), which is valid in every regime.

## Why two fields help

Δω in rad/s scales with the static field B0, while kex and pB do not. Recording at two fields changes Δω by a known factor, which breaks the correlation between pB and Δω and constrains kex. The way Rex changes with field also reports the regime: in the fast limit Rex grows with B0², and more slowly as exchange gets slower (Millet et al., 2000).

## What CPMG cannot tell you

- **The sign of Δϖ.** The dispersion depends on Δω², so A and B can swap shifts without changing the curve. resoFlow shows CPMG Δϖ as a magnitude. CEST or HSQC/HMQC shift comparisons can fix the sign.
- **Very fast or very slow exchange.** Above a few thousand s⁻¹ the curve is flat over the accessible νCPMG range. Far into slow exchange the minor-state signal relaxes away; CEST is then the better tool.

## Practical points

- **Repeat some frequencies.** Duplicate νCPMG points give an independent estimate of the measurement error. resoFlow flags residues whose duplicates scatter more than three times their reported errors.
- **Include the reference plane.** Without \(I_0\), R2,eff cannot be computed.
- **Check the plane list.** A wrong \(n_{cyc}\) list gives a wrong νCPMG axis and a wrong fit.
- **Match the module to the pulse sequence.** In-phase, TROSY, anti-phase, methyl multiple-quantum and other variants differ in what relaxes during the delay. See [Experiments](../experiments/index.md).

## Further reading

- Loria, J. P., Rance, M. & Palmer, A. G. (1999) A relaxation-compensated Carr–Purcell–Meiboom–Gill sequence for characterizing chemical exchange by NMR spectroscopy. *J. Am. Chem. Soc.* **121**, 2331–2332.
- Millet, O., Loria, J. P., Kroenke, C. D., Pons, M. & Palmer, A. G. (2000) The static magnetic field dependence of chemical exchange linebroadening defines the NMR chemical shift time scale. *J. Am. Chem. Soc.* **122**, 2867–2877.
- Hansen, D. F., Vallurupalli, P. & Kay, L. E. (2008) An improved 15N relaxation dispersion experiment for the measurement of millisecond time-scale dynamics in proteins. *J. Phys. Chem. B* **112**, 5898–5904.
