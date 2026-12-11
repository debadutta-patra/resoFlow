"""Generate docs/experiments/*.md from MODULE_METADATA in chemex_registry.py.

Usage (from the repository root):
    python3 scripts/docs/generate_experiment_pages.py \
        backend/app/services/fitting/chemex_registry.py docs/experiments

Reads the registry with ast (no imports, so ChemEx need not be installed).
"""
import ast
import json
import sys


def load_metadata(path):
    if path.endswith(".json"):
        return json.load(open(path))
    tree = ast.parse(open(path).read())
    for node in tree.body:
        target = node.target if isinstance(node, ast.AnnAssign) else (node.targets[0] if isinstance(node, ast.Assign) else None)
        if getattr(target, "id", "") == "MODULE_METADATA":
            return ast.literal_eval(node.value)
    raise SystemExit("MODULE_METADATA not found in " + path)


meta = load_metadata(sys.argv[1])
out = sys.argv[2]
SPIN = {
 "single_15n": ("Single-spin 15N", "G2N"),
 "two_spin_15n_1h": ("Two-spin 15N–1H (TROSY-style)", "G2N-HN"),
 "two_spin_1h_15n": ("Two-spin 1H–15N (in-phase/anti-phase)", "G2HN-N"),
 "single_13c": ("Single-spin 13C", "G2C"),
 "methyl_mq": ("Methyl 13C–1H multiple-quantum", "L3CD1-HD1"),
 "methyl_1h": ("Methyl 1H in-phase/anti-phase", "L3HD1-CD1"),
}
FAM = {"cest": "CEST", "cpmg": "CPMG", "relaxation": "Relaxation"}
USED = {
 "cest": "[CEST analysis](../user-guide/cest-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md)",
 "cpmg": "[CPMG analysis](../user-guide/cpmg-analysis.md) or a [combined exchange analysis](../user-guide/exchange-analysis.md)",
}
FLAGS = {
 "antitrosy": "`antitrosy`: set to true when the experiment selects the anti-TROSY component instead of the TROSY component.",
 "eta_block": "`eta_block`: an option of this module; see the ChemEx page for its meaning.",
 "dq_flg": "`dq_flg`: selects the double-quantum or the zero-quantum version of the experiment.",
}
EXTRA = {}
EXTRA["cpmg_15n_rc"] = """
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
"""
rows = {"cest": [], "cpmg": [], "relaxation": []}
for name, m in meta.items():
    fam = m["family"]
    rows[fam].append((name, m))
    spin_desc, spin_ex = SPIN.get(m.get("spin_system_format"), (m.get("spin_system_format"), ""))
    lines = [f"# {m['display_name']}", "", f"`{name}` · {FAM[fam]} · probe {m['probe']}", "", m["description"], ""]
    if name == "cpmg_15n_rc":
        lines += ["!!! info \"resoFlow plugin\"", "    This module ships with resoFlow. Its documentation is below rather than on the ChemEx site.", ""]
    lines += ["## Properties", "", "| Property | Value |", "| --- | --- |",
              f"| Family | {FAM[fam]} |",
              f"| Observed nucleus | {m['observed_nucleus']} |",
              f"| Default carrier | {m['default_carrier']} {m['unit_label']} |"]
    if m.get("sanity_range"):
        lo, hi = m["sanity_range"]; lines.append(f"| Expected shift range | {lo}–{hi} ppm |")
    if m.get("max_dw_warn") is not None:
        lines.append(f"| Δϖ warning threshold | {m['max_dw_warn']} ppm |")
    lines.append(f"| Residue key format | {spin_desc}, for example `{spin_ex}` |")
    lines.append("")
    if fam in USED:
        lines += ["## In resoFlow", "", f"Choose this module on the **Experiments** page of a {USED[fam]}.", ""]
        if m.get("max_dw_warn") is not None:
            lines.append(f"resoFlow warns when a starting or fitted |Δϖ| exceeds {m['max_dw_warn']} ppm, which usually means a mis-pick or a wrong carrier.")
            lines.append("")
    else:
        lines += ["## In resoFlow", "", "This module is listed in resoFlow's module registry. resoFlow's own [R1, R2 and hetNOE analyses](../user-guide/relaxation.md) fit relaxation directly and do not use it.", ""]
    var = m.get("variants") or {}
    pc = (var.get("phase_cycle") or {})
    if pc or m.get("parent_module") or m.get("flags"):
        lines += ["## Variants and options", ""]
        for k, v in pc.items():
            lines.append(f"- Phase-cycle variant `{k}`: use [`{v}`]({v}.md) if your pulse sequence uses the {k} phase cycle.")
        if m.get("parent_module"):
            p = m["parent_module"]
            lines.append(f"- This is the `0013` phase-cycle variant of [`{p}`]({p}.md).")
        for f in m.get("flags") or []:
            lines.append(f"- {FLAGS.get(f, '`'+f+'`')}")
        lines.append("")
    if name in EXTRA:
        lines.append(EXTRA[name].strip()); lines.append("")
    else:
        lines += ["## Settings", "", f"The experiment settings, their meaning and the expected data are documented by ChemEx: [{name} in the ChemEx documentation]({m['docs_url']}).", ""]
    lines += ["!!! note \"Generated page\"", "    The properties above come from `MODULE_METADATA` in `backend/app/services/fitting/chemex_registry.py`. Edit the registry, not this table, and regenerate.", ""]
    open(f"{out}/{name}.md", "w").write("\n".join(lines))
# index
idx = ["# Experiments", "",
       "resoFlow supports 29 experiment modules: 9 CEST and D-CEST, 18 CPMG and 2 relaxation modules. The module tells ChemEx which pulse sequence to simulate, so it must match the experiment you recorded.", "",
       "!!! tip \"Choosing a module\"", "    Match the module to your pulse program, not just the nucleus. In-phase, TROSY, anti-phase and multiple-quantum versions of the same experiment relax differently during the delay. If in doubt, check the ChemEx page linked from each module.", ""]
for fam, title in (("cest", "CEST and D-CEST"), ("cpmg", "CPMG"), ("relaxation", "Relaxation")):
    idx += [f"## {title}", "", "| Module | Name | Probe | Observed | Residue key |", "| --- | --- | --- | --- | --- |"]
    for name, m in rows[fam]:
        ex = SPIN.get(m.get("spin_system_format"), ("", ""))[1]
        idx.append(f"| [`{name}`]({name}.md) | {m['display_name']} | {m['probe']} | {m['observed_nucleus']} | `{ex}` |")
    idx.append("")
idx += ["`cpmg_15n_rc` is resoFlow's own module, added to ChemEx as a plugin. All others are part of ChemEx.", ""]
open(f"{out}/index.md", "w").write("\n".join(idx))
print(len(meta), "pages")
