# Structure viewer

The **Structure** tab of a project maps fitted NMR metrics onto a protein structure and exports publication-ready figures. It is controlled by the server setting `RESOFLOW_ENABLE_STRUCTURE_VIEWER`. The installer turns it on; in a development setup it is off unless you set it to `true`. When it is off, the tab is hidden and the API returns 404. See [Configuration](../administration/configuration.md).

## Uploading a structure

1. Open the project and choose the **Structure** tab.
2. **Upload** a `.pdb`, `.ent`, `.cif`, `.mmcif`, or `.bcif` file (up to 100 MB), or **Fetch** one by id — an RCSB PDB entry (`9jmt`) or a UniProt accession from AlphaFold DB (`P12345`). Files are stored in the project's `structures/` folder, so they travel with the project.
3. Pick the structure from the **Structure** dropdown.

A structure file named after its entry (`9JMT.cif`) keeps its PDB id: the file list shows it and the **Fetch** dialog pre-fills it, so a structure can be re-fetched or refreshed without retyping the id. Use the bin icon next to the dropdown to delete a structure from the project.

Structures are often numbered differently from the NMR assignment (for example 1–N versus 100–N). Two things handle this:

- **Residue numbering** — `auth_seq_id` (the author numbering most PDB files use) or `label_seq_id` (the mmCIF label numbering). PDB files carry no label ids, so the label option is disabled for them and auth numbering is used instead; the match report says so.
- **Residue Number Offset** — applied in the selected numbering: `structure residue = NMR residue + offset`.
- **Auto-detect Offset** — searches every plausible shift for the one that fits best. The score prefers residue-type matches when the project has a protein sequence (read with the project's sequence offset), then the number of residues that actually land on the structure, then the shift closest to aligning the first residues. The search window is derived from the structure's numbering, so structures numbered in the thousands are handled. It runs the numbering you selected and also runs automatically the first time a selection matches no residues.

If the numbers line up but the chemistry does not, the mapping panel warns that a number of residues have a different type in the structure — usually the sign that the offset is wrong.

![Structure Viewer with a structure selected and the Residue Mapping panel with its match report](../assets/screens/structure-upload-light.png#only-light)
![Structure Viewer with a structure selected and the Residue Mapping panel with its match report](../assets/screens/structure-upload-dark.png#only-dark)

The structure in these pictures is a model predicted with [AlphaFold Server](https://alphafoldserver.com) ([Abramson et al., 2024](https://doi.org/10.1038/s41586-024-07487-w)).

## Choosing what to display

Pick an **Analysis**, **Step**, and **Metric**. An analysis opens at its primary step with the default metric; a metric you chose stays when you change the step or the analysis, if it exists there. The metric list adapts to the analysis type:

| Analysis | Example metrics |
|---|---|
| CEST / CPMG / Exchange | Δω_AB, kex, pB, k_AB, k_BA, τ_B, CS_A/CS_B, red-χ², and R₁ᴬ, R₂ᴬ and R₂ᴮ at each static field |
| R1 / R2 / hetNOE | fitted rate (hetNOE: ratio) |
| Spectral density mapping | J(0), J(ω_N), J(0.87ω_H), τ_c, R₁, R₂, hetNOE, σ_NH, R_ex |

If the experiments of a step were measured at several temperatures, concentrations or D₂O fractions, ChemEx fits separate parameters for them. Each then has its own entry, such as *Δω_AB @ 25.0 °C* and *Δω_AB @ 35.0 °C*.

With a residue-specific model such as `2st_rs`, kex, pB, k_AB, k_BA and τ_B show the value of each residue.

Parameters that are the same for every residue (global kex/pB in a global fit) or held fixed in a step are shown dimmed with an explanation, rather than hidden.

## Signed versus magnitude

Chemical-shift differences (Δω) are negative for downfield-shifted nuclei, so their sign is information. For a signed metric the viewer shows a **Signed / |abs|** toggle next to the metric picker:

- **Signed** — values keep their sign. The colour scale is centred on zero and symmetric (`-|Δω|ₘₐₓ … +|Δω|ₘₐₓ`) with a diverging palette, so negative and positive shifts are distinguishable at a glance. The bar chart draws bars on both sides of a zero line and the legend reports the signed minimum and maximum.
- **|abs|** — values are plotted as magnitudes on a sequential palette, which is useful for spotting the largest shift regardless of direction.

The starting choice follows the metric: CEST Δω is signed because the experiment determines the sign, CPMG Δω starts as **|abs|** because ChemEx cannot determine its sign (the toggle then warns *sign undefined*). Metrics that cannot be negative (kex, pB, rates) have no toggle. Tube width always encodes the magnitude, since a width has no sign.

## Which residues have data

Every mapped residue is in exactly one of four states, shown with the same colour in the 3D view, the bar chart and the table:

| State | 3D view | Meaning |
|---|---|---|
| **Fitted** | coloured, clearly thicker tube | mapped, and the metric has a value |
| **Fit failed** | amber, thin | the metric was fitted for this residue but produced no value |
| **No data** | grey, thin | the metric was never computed for this residue |
| **Missing from structure** | not drawn | the NMR residue has no counterpart in the structure (red in the chart and table) |

By default, residues with values are at least several times thicker than the grey trace, so their colour and width are readable against the rest of the chain. **Minimum thickness** (below) makes the trace thicker. The table's **status filter** isolates, for example, every residue whose fit failed.

## The linked views

- **3D Viewer** — the structure as a putty tube. Tube width and colour follow the selected metric; residues without data are thin grey. The view follows the app's light/dark theme.
- **Table** — one row per mapped residue with value, error, and mapping scope. Sortable and filterable; a **probe** filter separates backbone and side-chain probes.
- **Sequence track** — a strip under the 3D view with one cell per residue position in the selected chain, coloured like the structure. Positions that exist in the structure but are not in the NMR assignment are shown pale, so coverage gaps are visible at a glance.
- **Bar chart** — the metric along the sequence.
- **Compare with** (next to the metric picker) opens a second 3D pane showing a different metric over the same mapping. The two panes share one camera: orbiting either moves both. Exports use the main pane's metric.
- The three views are linked both ways: hovering a row or a bar highlights the residue in 3D, clicking a row or a bar selects it **and moves the camera to it**, and clicking a residue in the 3D view selects it in the table and chart. Clicking empty space clears the selection.
- Hovering (or selecting) a residue shows a card in the 3D view with its value ± error, fit status and probe, and a link to the analysis that produced it.

Display options in **Colour**:

- **Palette** — five sequential ramps (viridis, plasma, cividis, inferno, magma) and two diverging pairs (blue–white–red, red–white–blue), with a live preview. The palette you pick is always the one drawn. On a signed metric with a linear scale the range stays centred on zero either way, but only a diverging palette gives zero a neutral colour; the panel points this out if you have chosen a sequential ramp.
- **Reverse palette direction** — flips the low and high ends.
- **Value range** — automatic from the data, symmetric about zero, or manual min/max. A bound you leave empty stays automatic, and so does a zero on a log scale.
- **Scale** — linear (default) or logarithmic for metrics that span orders of magnitude; a log scale plots magnitudes, so a signed metric loses its sign there. The colour bar then says *log scale*; its numbers, like the manual bounds, stay in the unit of the metric.
- **Show residues without data** — thin grey trace (default) or hidden.

Display options in **Representation**:

- **Base** — putty (tube width follows the metric), cartoon, ribbon (a slimmer cartoon), or surface.
- **Encode the metric by** — colour and width, or colour only. A surface has no thickness to vary, so it always uses colour.
- **Minimum thickness** — the thinnest part of the model, as a share of the thickest. Raise it when residues without data are too thin to see. The values are spread over the remaining range, so they can still be told apart. Hidden residues stay hidden, and the setting has no effect when only colour shows the metric.
- **Show sidechains as sticks**.
- **Sphere on the probe atom** — a sphere on the backbone N of every residue with a value, so a sparsely covered stretch is still findable in a cartoon view.

The status colours (**fit failed**, **no data**, **missing from structure**) are part of the saved view: they are used by the 3D view, the bar chart, the sequence track and both script exports.

Display options in **Scene**:

- **Background** — match the app theme (default), white, or black; a fixed background is what you want for a figure.
- **Orthographic projection** — removes perspective foreshortening.
- **Outline silhouette** — draws a dark outline around the model.
- **Colour bar** — shows the metric's colour scale in the corner of the view, and includes it in image exports.
- **Highlight** — enter a threshold to mark every residue above it (a signed metric compares `|value|`, so both directions are caught) and optionally label those residues in 3D.

Display options in **Residue Mapping**:

- **Residue numbering**, **Chain** and **Map to all chains** (homo-oligomers).
- **Model** — only for a multi-model file (an NMR ensemble). The mapping and the 3D view both use the model you pick; a single-model file hides the control.

![One residue selected in the 3D view, the sequence track, the bar chart and the residue table, coloured by signed Δω](../assets/screens/structure-linked-views-light.png#only-light)
![One residue selected in the 3D view, the sequence track, the bar chart and the residue table, coloured by signed Δω](../assets/screens/structure-linked-views-dark.png#only-dark)

## Saving and reusing a view

Everything above — structure, metric, colours, representation, scene and camera — is the project's *view*, and it is remembered per project.

- **Remember camera** stores the current camera in the view; **Forget camera** returns to automatic framing.
- **Saved views** keeps named copies. Type a name and press **Save**, then **Apply** any entry to restore that whole view, including the camera. A saved view is a full snapshot, so it is safe to experiment.
- **Reset view** restores every setting to its default. The structure, analysis, step and metric stay as chosen.

If the view cannot be loaded, the page says so and saves nothing, so the stored view and the saved views stay as they are. **Load again** brings them back and keeps what you have chosen or saved in the meantime.

## Exporting

| Export | What you get |
|---|---|
| **Everything (.zip)** | The structure file, both scripts, the `.defattr`, the values CSV, the colour-bar legend and a README — everything needed to reproduce the figure elsewhere |
| **PyMOL Script (.pml)** | Loads the structure and shows it as a putty tube with the colours and widths of the view, or as a plain cartoon when only colour shows the metric |
| **ChimeraX (.defattr + .cxc)** | A zip with `.defattr` attribute files plus a `.cxc` script; the structure file is in the zip too |
| **Structure with values** | The structure file with the metric, sign included, written into the B-factor column; occupancy 0 marks a residue with no value. Opens colour-by-B in any viewer. mmCIF keeps full precision, PDB rounds to two decimals |
| **CSV Mapping Table** | The residue mapping table (NMR key, positions, value, error, scope, probe) |
| **PNG Snapshot** | A snapshot of the current 3D view, rendered off-screen in the browser at 1×, 2× or 4× the on-screen size, optionally with a transparent background, and with the colour bar composited in |
| **Copy script** | The same PyMOL script, on the clipboard, for pasting into a running PyMOL session |

Exports are generated from the saved view, not from loose query parameters, so a downloaded script reproduces the screen exactly — same scale, range, palette direction, representation and no-data styling.

The scripts are literal: every residue's value is written into its own line, so PyMOL and ChimeraX need no Python and cannot recompute anything. Open them in the usual way:

```bash
pymol view.pml              # PyMOL
chimerax view.cxc           # ChimeraX (the .defattr files sit next to it)
```

Image exports render off-screen, so **2×/4×** really is that many pixels (not an upscale), and a transparent background is available for slides.

Every change runs the PyMOL script in the real PyMOL and measures the colours and widths it draws. ChimeraX is not part of those automatic checks: its tests run only where ChimeraX is installed.

**Camera.** If you pressed **Remember camera**, the pose you captured is written into both scripts: PyMOL gets a `set_view` matrix (column-major model→camera rotation, rotation origin, clip planes, signed field of view) and ChimeraX a `view matrix camera` (row-major rotation plus translation). Without a stored camera the scripts frame the structure themselves (`orient`). The conversion is **best effort** — the two programs handle projection and aspect ratio slightly differently, so the framing matches but is not pixel-identical. Both paths have tests against the installed programs, including a round trip through PyMOL's `get_position`.

In both scripts the colour and the width are those of the 3D view: the width follows the magnitude, and the colour follows the signed value, the magnitude or its logarithm, as chosen. Worth knowing:

- **PyMOL columns.** PyMOL reads a tube width only from the B-factor column, so in a view that shows the metric by width the script puts the width there, once the colours are set, and the metric in `partial_charge`. To colour by the metric again, use `spectrum partial_charge`. With colour only, or a surface, the metric stays in the B-factor column and the width is uniform; if some values are negative and the view shows magnitudes (**|abs|** or a log scale), the B-factor column holds the value the colour follows and `partial_charge` the metric with its sign.
- **ChimeraX attributes.** The metric, with its sign, is always the residue attribute `resoFlow_metric`. The tube width is `resoFlow_width`, and when the colour follows a magnitude or a logarithm that number is `resoFlow_color`. Each has its own `.defattr` file.
- **ChimeraX insertion codes** cannot be expressed in an atom spec, so those residues are matched by number only and the `.defattr` files list them in a comment.

![Export panel of the Structure Viewer](../assets/screens/structure-export-menu-light.png#only-light)
![Export panel of the Structure Viewer](../assets/screens/structure-export-menu-dark.png#only-dark)

!!! warning "Export scripts from resoFlow 2026.12.0 again"
    The PyMOL scripts of 2026.12.0 drew every residue in the same grey and at the same width, and the ChimeraX scripts drew the most negative values thinnest. With **|abs|** or a log scale, the colours of the ChimeraX scripts were wrong too, and on a log scale also those of the app and its PNG images. If you made a figure with that version, open the view again and export it once more.

## Verifying a mapping

After choosing an analysis, step, and metric, check the **residues** counter next to the table and the **Match report** under **Residue Mapping**:

- A matched count equal to the number of NMR residues means every residue was placed. If it reads 0, press **Auto-detect Offset** or set the offset by hand until residues line up.
- A row showing `-` in **Value** is not fitted: check the **Status** column — *Fit failed* means the fit produced no value, *No data* means the metric was never computed for that residue, and *Missing from structure* means the residue has no counterpart in the file (usually a wrong offset).
- Residue numbers in **Pos** should increase in step with the NMR keys; a constant difference is the offset.

Then hover a table row: the same residue should highlight in the 3D view. Download the **CSV Mapping Table** and confirm the `struct_res_num` column equals `nmr_res_num` plus the shown offset.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The **Structure** tab is missing | Feature flag off. Set `RESOFLOW_ENABLE_STRUCTURE_VIEWER=true` and restart the API. |
| 3D view says "Failed to load 3D viewer" | The structure file could not be read. Check that the file is intact PDB/mmCIF and under the size limit. |
| Table shows 0 / 0 residues | No analysis, step, or metric selected, or the analysis has no completed results bundle. |
| Every row shows `-` | The offset is wrong (residues did not match) or the metric has no per-residue values in this step. |
| No steps or metrics for an analysis that has results, after an update of resoFlow | Its results have not been read again yet. Open the analysis once, wait until its results are shown, then reload the Structure tab. |
| A red message says the view could not be loaded | The server did not answer with the stored view. Nothing is saved until you press **Load again**, so the stored view is safe. |
| **PNG Snapshot** falls back to an error | The 3D view is not mounted (no structure or residues selected). Select both, then export again. |

