# Projects and spectra

A project groups a set of spectra, the protein's sequence and metadata, and every analysis run on them. Its files live in a directory on the resoFlow server, with a `project.json` index that is kept in step with the database.

## Creating a project

1. On the dashboard, choose **New Project**.
2. Enter a name and a **local directory path**: an existing directory the server can read and write. resoFlow creates a subfolder there for the project.
3. Use the folder button to browse the server instead of typing the path.

The file browser can only reach the data directory chosen at install time and any extra directories your administrator added. Anything else is refused. See [Extra browsable directories](../administration/browse-roots.md).

## Importing a project

If a directory already holds a `project.json` index, for example a project moved from another resoFlow installation, choose **Import Project** and point it at that directory. resoFlow reads the metadata and spectrum list back into the database.

## Project tabs

| Tab | Contents |
| --- | --- |
| **General Information** | Project name, protein sequence and molecular weight (kDa). Choose **Save Changes** after editing. |
| **Spectra** | The spectra in this project. A **Fitted** badge appears once peak fitting has run. |
| **Analysis** | The analyses run on this project's spectra. |
| **Structure** | Protein structures and the structure viewer. Shown only when the feature is enabled. See [Structure viewer](structure-viewer.md). |

The sequence is used to label residues by type (for example `G14` rather than `14`), for reports, and to check the residue offset in the structure viewer.

![Spectra of a project, with the sections of the project in the sidebar](../assets/screens/project-tabs-light.png#only-light)
![Spectra of a project, with the sections of the project in the sidebar](../assets/screens/project-tabs-dark.png#only-dark)

## Adding a spectrum

1. On **Spectra**, choose **Add Spectrum**.
2. Browse to a processed pseudo-3D NMRPipe `.ft2` file or a Bruker `pdata` directory.
3. resoFlow reads B0 from the file: `FDF2OBS` in NMRPipe headers, `SFO1` in Bruker `acqus`. Check the value afterwards.

Choose a spectrum card to open it. The **×** on a card removes the spectrum and, after confirmation, its fit-result files.

If you have only the raw data, and your administrator has enabled it, choose **Process Raw Data** instead. See [Processing raw data](raw-data-processing.md).

## Describing a spectrum

Open a spectrum and fill in its **General Information**. Required fields depend on the experiment type:

| Experiment Type | Required fields | Notes |
| --- | --- | --- |
| `T1` | VD List | Relaxation delays in seconds |
| `T2` | VC List, Delay (s) | Cycle counts and the delay per cycle |
| `hetNOE` | hetNOE Sequence | Plane order: `0, 1` (no saturation, saturation) or `1, 0` |
| `CPMG` or `CPMG-RD` | VC List or VD List, T-Relax (s) | VC list: CPMG cycles per plane. VD list: frequencies in Hz or delays in s |
| `CEST` | F3 List, B1 (Hz) | Offsets in absolute ppm, in the order recorded; offsets more than 10 kHz below the carrier are reference planes |

Every spectrum also takes **B0 (MHz)**, **Temperature (K)**, **Carrier (ppm)** and a **Peaklist** path.

!!! warning "How a CPMG plane list is read"
    resoFlow reads a VC list as cycle counts. If a list's largest value is above 80, or the file is a VD list, values of 1 or more are read as frequencies in Hz and values below 1 as delays in seconds. Check the generated experiment file on the analysis's **Experiments** tab to confirm the cycle counts are what you recorded.

![General Information of a CEST spectrum with its F3 list, B1, T-Relax and carrier filled in](../assets/screens/spectrum-general-information-light.png#only-light)
![General Information of a CEST spectrum with its F3 list, B1, T-Relax and carrier filled in](../assets/screens/spectrum-general-information-dark.png#only-dark)

## Creating an analysis

On the project's **Analysis** tab, choose **Add New Analysis**, give it a name and pick a type:

| Type | What it does | Guide |
| --- | --- | --- |
| **R1** | Exponential fit of longitudinal relaxation | [Relaxation](relaxation.md) |
| **R2** | Exponential fit of transverse relaxation | [Relaxation](relaxation.md) |
| **hetNOE** | Heteronuclear NOE intensity ratio | [Relaxation](relaxation.md) |
| **SDM** | Reduced spectral density mapping from R1, R2 and hetNOE | [Spectral density mapping](spectral-density-mapping.md) |
| **CEST** | ChemEx fit of CEST or D-CEST profiles | [CEST analysis](cest-analysis.md) |
| **CPMG** | ChemEx fit of relaxation dispersion | [CPMG analysis](cpmg-analysis.md) |
| **Combined Exchange** | One ChemEx fit of CEST and CPMG data together | [Combined exchange analysis](exchange-analysis.md) |

Choose an analysis card to open it. The bin icon deletes the analysis; this cannot be undone.
