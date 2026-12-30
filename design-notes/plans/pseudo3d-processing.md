# Pseudo-3D spectrum processing with NMRPipe

**Status:** phase 1 (backend) done on `feat/pseudo3d-processing`, off by default; phases 2 and 3 done as described in §5.6 and §5.7. Tried with all 339 recorded local 3D sets (§5.8), and on a fresh install with its own Podman storage. Built on spex v0.1.2 since 2026-12-30, with 2Ds of several experiments (§5.11). Open: the flag stays off (§5.7) · **Date:** 2026-12-24 (fifth version, with the decisions of §8)
**spex reviewed at:** `ae71444` (`main`) · **resoFlow reviewed at:** `0c0dc38` (`main`, same content as `7d37c86`)

**resoFlow can start now; no spex change blocks it.** Since the fourth version (`621ebec`), spex has rebuilt its conversion page. That settles the carrier question: the form can now take carriers from `O1/BF1`, which reproduces the existing spectrum of experiment 10 exactly. The other requests to spex are still open: no tagged release, no documented provider, no switches for single features, and the phasing sliders still count a phase twice (§4).

## 1. Goal

Take a raw Bruker pseudo-3D experiment (CEST, CPMG, R1, R2, hetNOE) and produce a registered resoFlow `Spectrum`, ready for peak fitting, without leaving the app.

**In the first release:** uniformly sampled Bruker `ser` data with one frequency-domain indirect axis and one series axis. All 104 local sets of this kind are read correctly and accepted by spex's form.

**Not in the first release:** NUS, Varian and JEOL data, true 3D and 4D, peak picking.

**Out of scope:** TRACT and other series of 1D spectra, which are not pseudo-3D, and any editing of scripts by users (§8).

## 2. Recommendation

**spex provides the viewer and writes the scripts. resoFlow has the forms, runs the jobs and keeps the records.**

> **Changed while building phase 2:** resoFlow draws its own two forms, because spex's come with a script editor and §8 rules that out. It also starts spex for each request instead of keeping one server per user. The rows and bullets below are the original proposal; §5.2 and §5.6 describe what was built.

- **`@spex/viewer`** in a resoFlow page, for converting, processing, phasing and viewing.
- **`spex-server` with `SPEX_ACCESS=view`**, one per user and project, behind a logged-in resoFlow route. It inspects data, generates scripts and serves spectra. It cannot write files or run jobs.
- **A resoFlow provider**, a small subclass of spex's `HttpDataProvider`. It passes reading on to spex, and turns "run" into a request to resoFlow with the form's typed parameters.
- **Celery** runs the scripts in a throwaway container made from an image with NMRPipe and a C shell. spex is not in that container.

**Changed from the fourth version**

| Fourth version | Now |
| --- | --- |
| Carriers had to be corrected by hand to match existing data | One choice in spex's form, **From O1/BF1**. resoFlow stores it with the recipe. |
| resoFlow warns when `ser` is larger than the parameters say | spex's form warns, and refuses sizes that go past the end of the file |
| Wrong numbers could pass unnoticed | The form and script generation both refuse them, with the reason |

| Option | Verdict | Reason |
| --- | --- | --- |
| **View-only server, viewer with resoFlow's provider, jobs in resoFlow** | **Chosen** | No forms to build twice. Runs are recorded, queued and sandboxed like ChemEx fits. |
| resoFlow builds its own forms | Rejected | Much more work for the same result |
| All of spex with `SPEX_ACCESS=full` | Rejected | It lets a user run any program, so each user would need a container of their own. Jobs end when that server stops, and resoFlow would have no record linking a spectrum to its processing. |

spex is MIT OR Apache-2.0, which is compatible with resoFlow's GPL-3.0.

## 3. What was tested

Release build of spex `ae71444`, NMRPipe 13.0, scratch copies of local data.

### Conversion and processing

| Check | Result |
| --- | --- |
| Loop order and sizes of the 106 local series sets | **104 of 104** uniform sets right. The other 2 are NUS. |
| spex's own form check on those 106 sets | Accepts the 104, refuses the 2 NUS sets, and warns about the 4 whose `ser` is larger than the parameters say |
| CEST experiment 10 with carriers from `O1/BF1`, then the existing processing script | 64 × 256 × 451, **data and axis headers identical** to the existing spectrum |
| Data with an empty or a missing `pulseprogram` | Identical to the versions corrected by hand |
| Planes in acquisition order (CPMG 21), by sending 1…N as the delay list | The same planes as spex's sorted output, in recorded order |
| Script generation for all 1,692 readable local sets | 1,603 accepted. The new number checks refuse 89, none of them a pseudo-3D series. |

### Shell text in data files

The crafted Bruker, Varian and JEOL files were converted again. **No marker command ran.** Five text values are refused with a message that names the field, and a damaged `DECIM` leaves a visible note. JEOL file names with `;` or a space are quoted in the script.

### Running jobs through resoFlow's side

A scratch page with resoFlow's React, stylesheet and content security policy, a FastAPI proxy, a **view-only** spex server and a provider of about 40 lines. The provider written for the previous spex worked **unchanged** with the new conversion page.

| Check | Result |
| --- | --- |
| Convert with carriers from `O1/BF1` and **Open in Process Mode** | The host received the typed values, ran the script, and the result opened by itself |
| An invalid entry (`16x` as spectral width) | Marked in the form; Save and Execute are switched off until it is corrected |
| Process with 35°, add 85° with the slider, process again | The host received 35°, then 120°. All 14 planes **identical** to running spex directly. |
| Cancel button during a conversion | The job stops and the page shows "Cancelled" |
| A `fid.com` already in the folder | spex asks before replacing it (see §4) |
| A job or a script write sent directly to spex; a file outside the data folder | Refused (403) |

Checked with an earlier spex version and not repeated: login, separation of two users, dark theme, Vite's development server, restoring a saved recipe after a reload, and scripts inside a container with ChemEx's restrictions.

**Not tested:** macOS, and series data recorded with `aqseq 321`. There is none locally; the 227 local sets with that order are true 3Ds.

## 4. spex

### Wanted from spex

None of these blocks the first resoFlow phases. Items 1 to 4 were raised in the fourth version and are not in `ae71444` or on any other pushed branch.

1. **A tagged release** with the viewer package. Release notes and licence notices for 0.1.0 are ready on `chore/release-0.1.0`; spex lists its hand tests as still open. Viewer and server must come from the same version, so until then resoFlow builds both from one pinned commit.
2. **Phasing sliders that start again after a run.** After Execute the slider keeps its 85° although the new data already contains it. The next small move, to 86°, changed the form from 120° to 206°. spex copies this from nmrDraw on purpose, so an option for the host, or a reset after a run from the form, would be enough.
3. **The provider as a documented way to embed.** `docs/EMBEDDING.md` describes only `HttpDataProvider` as it is. Useful additions: a paragraph and a test in `e2e/host` for a host that runs jobs itself, and the types `ProcParams`, `ConversionSpec`, `JobRequest`, `JobEvent` and `JobHandle` exported from `@spex/viewer`. Without them the interface may change unnoticed.
4. **A way to switch off single features.** The viewer knows only "may save" and "may run jobs". resoFlow allows runs from the form but not the script editor, 1D trial or Auto (NMRPipe). They are refused with a message, but still shown as available.
5. **Transform flags from the parameters.** The processing form leaves `FT -alt` off for States-TPPI data (`FnMODE` 5, which the conversion names "Complex") and `FT -neg` off where TopSpin has `REVERSE = yes`. Both give a good-looking spectrum with wrong shifts. resoFlow sets them itself (§5.8).
6. **Odd increments.** An indirect axis with an odd number of increments makes NMRPipe wait forever in echo/anti-echo mode. spex could leave the last one out, or refuse it.
7. **Small information leak.** For a path outside the data folder, the server answers "not found" when its parent folder does not exist and "forbidden" when it does, so a user can find out which folders exist. No content is exposed. One answer for both would close it.

### Handled in resoFlow

| Behaviour | Handling |
| --- | --- |
| Phasing sliders after a run (item 2 above) | Set them back to 0 when a run has finished and the new data is loaded (tested: the form keeps its phase over several runs). This uses the viewer's store, which is not a documented interface. |
| spex asks "Replace fid.com?" when the folder holds a script that the open page did not write, which after a reload includes resoFlow's own | Let the provider answer that the file does not exist; resoFlow keeps the earlier scripts with the run |
| The phasing row's **Apply to script** writes through spex and is refused | Answer that call in the provider, or leave it: the form already follows the sliders |
| spex sorts planes by delay; 57 local sets have unordered lists, and resoFlow matches lists by position | Send 1…N as the delay list and keep the real list beside the spectrum |
| `fq3list` (CEST offsets) is not read, and hetNOE sets have no list | resoFlow reads and pairs the list |
| Processing writes one file per plane | Join them with `xyz2pipe … \| pipe2xyz -out spectrum.ft2` (tested) |
| The list is longer than the planes (2 sets) | Show the warning and ask for confirmation |
| NUS data with a series axis (2 sets) | Refuse with a clear message |
| spex starts with carriers from water and temperature. The 14 local series sets whose `fid.com` settles it are mixed: 10 use `O1/BF1`, 4 use water. For experiment 10 the difference is 0.074 ppm in 1H and 0.087 ppm in 15N, which shifts every peak. | A new run starts from water and the recorded temperature (§8). The user can choose `O1/BF1` in spex's form. resoFlow stores the choice with the recipe, shows it when the spectrum is added, and warns when spectra to be analysed together used different ones. |

## 5. Design

### 5.1 Flow

```mermaid
graph LR
    UI["Processing page + @spex/viewer"] -->|provider: typed parameters| API["FastAPI"]
    UI -->|view requests| API
    API -->|adds token| SX["spex-server, view only"]
    API -->|enqueue| W["Celery: processing queue"]
    W -->|stage raw files| D["project/processing/uuid"]
    W -->|run scripts| C["Container: csh + NMRPipe"]
    C -->|spectrum.ft2 + log| D
    SX -->|reads| D
    W -->|check, register| DB[("Spectrum + project.json")]
```

### 5.2 Security rules

- **The client sends typed parameters, never script text.** The API has spex generate the script again from them and stores it. Whatever script the browser saw is not used. Users can read and download it, never edit it: they fill in values, and spex checks them.
- **resoFlow limits the parameters itself.** It always sets the input and output paths, and accepts only the fields the first release supports: no resampling, extrapolation, intermediate files or automatic phase in the script. It ignores the `notes` and `choices` that spex's form sends along, and checks that the sizes fit `ser`, because only the form does that. spex checks the text values; the container is the last line of defence.
- **Keep a test for hostile data files** in resoFlow: crafted files must leave no marker file. It must fail if a pinned spex older than `50fc31f` is used.
- **The provider is convenience, not protection.** It tells the viewer that jobs are allowed, but every rule is enforced by the API and by spex's `view` level.
- Raw data is authorised with `PathCapability.READ`. Only `ser`, the `acqu*s` files, the pulse program and the lists are copied into the run folder, through the `path_auth` helpers. Neither spex nor the container sees a path the user chose.
- **Viewer routes:** `routers/processing_viewer.py` answers only the reads the viewer needs, for `spectrum.ft2` of one finished run, and with resoFlow's own login. It fetches the run through `routers/deps.py` and sends no address, header or path from the client on to spex. The spectrum's id is the run's.
- **Server process:** started for one request with that run folder as its data root, on a port chosen by the system, with a random token and none of resoFlow's secrets in its environment. It ends with the request, so there is nothing to stop at logout or when a grant is withdrawn.
- **Job container:** the same flags as ChemEx and only the run folder mounted, with a time limit as a safety stop for a stuck run. The current folder comes last on the program path, so nothing in it can stand in for a program.
- The worker rebuilds its authorisation context when the task starts and again before it registers output.
- Processing always runs in a container. There is no `local` launcher for it.
- The viewer routes, the spex process and the container are listed in `security-risks.md`.

### 5.3 NMRPipe delivery

`containers/Containerfile.nmrpipe` builds the job image. **While it is built, it downloads NMRPipe from the official site** (`www.ibbr.umd.edu/nmrpipe`, about 230 MB) and runs NMRPipe's own installer. resoFlow's source holds only the addresses and the checksums of the files it was tested with.

- `./containers/build.sh --nmrpipe` builds it. It is not part of the normal build, the offline bundle or any registry, so resoFlow still does not hand out NMRPipe.
- When the site serves a newer version, the checksums no longer match and the build stops. The administrator can accept the new files, or wait for a resoFlow release that was tested with them.
- Only the four needed files are fetched and one platform is kept. TALOS, SMILE and the graphics parts are left out.

Cite Delaglio et al. (1995) in the interface, documentation and provenance record.

### 5.4 Backend

| Piece | Content |
| --- | --- |
| `models.ProcessingRun` | uuid, project, name, status, versioned recipe (JSON), source path, Celery id, launcher handle, error, spex and NMRPipe versions, timestamps; `Spectrum.processing_run_id` nullable |
| `services/processing/` | `recipe.py` (schema and allowed fields), `lists.py` (list pairing), `staging.py`, `spex_server.py` (start, stop, token, calls), `engine.py` (job container), `checks.py`, `runs.py` (states, create, submit, register), `tasks.py` |
| `routers/processing.py` | `/api/projects/{project_uuid}/processing`: create, convert, process, cancel, status, log events, register |
| `routers/processing_viewer.py` | `…/processing/{run_uuid}/viewer/api/v1/…`: read-only, HTTP only |
| `launchers/` | Unchanged. Their waiting and results follow ChemEx's heartbeat files, which scripts do not write, so `services/processing/engine.py` runs the job container with the same flags. |
| Images | `resoflow-spex` (built from the pinned commit, copied into the API and worker images) and `resoflow-nmrpipe` (jobs) |
| `celery_app.py` | `processing` queue, added to the worker command in quadlet, systemd **and** macOS units |
| `features.py` | `RESOFLOW_ENABLE_PROCESSING`, default off |

Run folder: `<project>/processing/<uuid>/` with `recipe.json`, `fid.com`, `nmrproc.com`, `run.log`, the list file and `spectrum.ft2`. The staged `ser` and the intermediate planes stay while the user adjusts phases, and are deleted when the spectrum is added to the project; they can be recreated from the source.

A run is separate from `Analysis` because it creates spectra, whereas an analysis needs existing ones.

### 5.5 Checks

Exit code 0 is not proof of a good spectrum: the wrong conversions found earlier also reported success.

**Before the run**
- One axis is a series, and its size agrees with the list and with `ser`.
- For CEST, the planes paired with offsets. Both sets examined have one plane more than offsets (64 and 63; 62 and 61). `cest_builder.py` assumes extra planes are reference planes **at the start**, and silently skips residues when there are fewer planes than offsets. The page shows the pairing and the user confirms it.

**After the run**
- Shape equals the recipe, all values are finite, and no plane is empty.
- Strongest signal against noise in each plane. Warn when no plane has clear peaks.

### 5.6 Frontend

`/projects/:projectUuid/processing` lists the runs and starts new ones. `/projects/:projectUuid/processing/:runUuid` holds one run:

1. **Convert** (resoFlow's form, filled in by spex): sizes, modes, carriers and labels, the source of the carriers, the order of the loops.
2. **Process** (spex's window, with the page to itself): its processing panel, the FIDs or the spectrum, phasing row, Execute, Cancel and job log.
3. **Add to project**: experiment type, list and its pairing with the planes, delays and fields.

Beside the forms of steps 1 and 3 the same window shows the data without its panel. The log and the scripts (read-only) are tabs of their own.

Until 2026-12-28 step 2 was a form of resoFlow's, with the FIDs and the spectrum as separate views and a button that phased both axes. spex's window made all of it a second way to do the same (§8).

- `lib/spexProvider.ts` holds the viewer's provider. Jobs and file writes do not exist on the server. Only this file and `lib/spexProcessing.ts` know spex's calls.
- `lib/spexProcessing.ts` (`ProcessingProvider`) lets the panel believe that it writes and runs `nmrproc.com`. Its "script" is the form's values as JSON, kept in the page. Execute sends the values to `POST …/process`, and the page's polling of the run and its log become the job's events. Text that did not come from the form cannot be written or run.
- Defaults come from the server, so the transform flags of §5.8 are kept.
- The panel takes values only when a FID is opened, so `SpexProcessing.tsx` opens the FIDs first and then the spectrum.
- After a run the sliders go back to 0, but only once the new header has been read. Before that, the reset would put the old phase into the form.
- **The panel is never closed in spex.** A closed panel comes back without its form if that had no unsaved changes (`ae71444`). `SpexProcessing.tsx` opens it again at once and folds it with styles.
- The phasing row is open from the start. spex has no setting for it, so `SpexProcessing.tsx` presses its key once.
- spex accepts only a file series as the output of a pseudo-3D script. The provider answers for `ft/test%03d.ft2` with `spectrum.ft2`.
- `SpexProcessing.css` hides Update, Edit Script, Settings, Output, the Special section, the phasing row's Auto (NMRPipe) and the Script and 1D trial tabs, by test id and title. spex has no switches for them yet. Check these when the viewer is updated.
- A finished run has no raw data, so `SpectrumPanel.tsx` shows only its spectrum.
- The viewer is a lazy chunk, vendored in `frontend/vendor/` from the commit pinned in `containers/images.env`; `test_deploy_scripts.py` compares the two.
- Not built: the overlay and strips workspaces.

### 5.7 Reuse, batches and records (built in phase 3)

- There is no separate list of saved recipes: any processed run lends its values (`values_from` on create). The new run keeps a copy, so the source can be deleted.
- Carried over: carrier source and temperature, the differences between the conversion form as sent and as spex had read it (by axis role, never sizes), and the whole processing form. Everything else is read from the new data. A typed carrier position counts only with the same carrier source. Other nuclei are refused.
- `start` generates and checks both scripts at creation; the worker then queues the processing itself after the conversion. If a check fails, the run waits for its user with the reason. The page sends one create request per experiment.
- Reports and archives get their records from the database (`records.py`), because ChemEx run folders know nothing of the raw data.
- The installer option is `--with-nmrpipe`. The flag stays off without it: the image is a 230 MB download from another site, which an install should not start unasked.

### 5.8 What the recorded data showed

All 339 local 3D sets went through the module on copies: 104 series sets end in a spectrum, 2 CEST sets are refused as non-uniformly sampled, and the other 233 are refused because they are not a series. Then each kind of experiment was compared with another one of the same sample by the position of its peaks. That found three faults no exit code or picture shows:

- **States-TPPI** (9 hetNOE sets): peaks off by half the 15N width without `FT -alt`.
- **`REVERSE = yes`** in TopSpin's `pdata/1` (2 CPMG sets with another version of the pulse program): peaks mirrored about the 15N carrier without `FT -neg`. No other series set has this mark, and no other one is mirrored.
- **Odd number of increments** (9 sets stopped early): in echo/anti-echo mode NMRPipe waits for the missing half without end. The last increment is now left out, with a note on the form, and odd numbers are refused.

`acquisition.py` reads the first two from the raw data and sets the form's starting values. Values taken from another run keep its phases but get these two flags as their own data needs them.

### 5.9 Automatic phasing, FIDs and the carrier

- **`phasing.py` searches P0 of both axes at once**, on the strongest plane of the finished spectrum, by the least negative intensity; missing imaginary parts come from a Hilbert transform. NMRPipe's `basicAutoPhase.com` finds the direct P0 only and assumes the indirect one is right, which a new user's spectrum is not. The API does it in well under a second; the script then gets plain numbers, so a run stays reproducible.
- **The page no longer uses it** (2026-12-28, §8). `POST …/find-phases` is still there. spex's **Auto** finds the direct P0 on the plane shown. On the 28 Hz CEST set of the demo it gave 133° with the indirect axis 90° off, and 129° once that was in phase; the search here gives -50°, the same phase turned by 180°.
- **P0 `Auto` in the X form is NMRPipe's own search** (`basicAutoPhase.com`, written into the script by spex and run in the container). The form and the script keep `Auto`; the phase found is read from the log and stored as `recipe.auto_p0`, so the spectrum's phase is always known. A run that prints none fails. Values taken over by another run keep `Auto`, not the number. The phasing row's **Auto (NMRPipe)** stays hidden: it runs script text.
- **P1 is not searched.** Of 47 hand-written scripts for local sets, 45 use P1 = 0 on both axes.
- **Only points above 20 % of the strongest one count.** The automatic baseline correction distorts a spectrum that is far out of phase; without this limit a single-peak spectrum came out 27° wrong. With it 9° are left, and a second search removes them. The limit makes the search flat for some degrees around the answer when there are few peaks, so the middle of the equally good phases is taken.
- Compared with hand-set phases of 9 series sets: within 7° on both axes for all of them. Hand-set values of one sample differ by 7° among themselves.
- **FIDs** are opened as spex's file series through the same read-only routes, until registration removes them.
- **The CEST carrier is O/BF**, not the spectrum's own: `bf ppm` lists use that scale.

### 5.10 Processing again

- A finished run stays closed: its raw copy is gone, and reports refer to it. **Process again** is the existing create request with `values_from` and `start`, so the new run has all steps, FIDs included.
- `POST /replace-spectrum` moves an existing spectrum to the new run. It keeps its UUID, settings, lists (copied, so that the old run can be deleted) and peaks, whose points are calculated from ppm at every use. The peak fit is unlinked.
- Which spectra qualify follows from `source_path`; nothing extra is stored. Refused with a reason while an analysis uses the spectrum (`records.analysis_spectra`: report records are read through the spectrum's run, so they would change afterwards), while its peaks are fitted, or with another number of planes.

### 5.11 Several experiments in one 2D

spex v0.1.2 (`5d5df10`) reads the loops of the pulse program and proposes how to split a 2D. Its script writes one FID per experiment (`fid/test%03d.fid`), which is the plane series resoFlow already handles, so the steps after Convert did not change.

- `interleaveFound` (what was found, how sure, why) goes to the form but is never accepted back. `interleave` is the split itself. A certain proposal is filled in, an unclear one must be confirmed, and a 2D without a proposal is refused with spex's reasons.
- Only `output: separate` is accepted. Sums, differences and custom coefficients make planes that match neither a list nor a reference.
- spex can sort planes by `tau`. resoFlow leaves that out: planes stay as recorded and the list is paired with them in step 3.
- Detection needs `pulseprogram`, `acqu2` and `audita.txt`, so staging copies them. The audit trail also shows the parts made by TopSpin's `split`, which are not split again.
- A split confirmed by the user is reused only for data with the same loops (`key`).
- Checked on one recorded hetNOE: both planes equal TopSpin's own split to float precision.

## 6. Phases

Each phase is one pull request or a short series, starts from resoFlow's `main`, and ends at its gate.

| Phase | Repository | Work | Gate |
| --- | --- | --- | --- |
| **1. Job path** | resoFlow | Job image and container, model and migration, queue, staging, allowed fields, spex process, router | An API call turns a raw folder into a registered spectrum that peak-fits; hostile files leave no marker; path-scoping tests pass in both modes; ChemEx launcher tests unchanged |
| **2. Page** | resoFlow | Viewer routes, provider, viewer, forms of §5.6 | One CEST, one CPMG and one R2 set processed in the browser, with results equal to the API's; user A cannot reach user B's data; contrast audit at 0 failures |
| **3. Release** | resoFlow | Saved recipes, batch runs, provenance in reports, installer option, documentation, roadmap | A fresh Podman install processes a data set; flag on by default; package and server come from a tagged spex release |
| **Alongside** | spex | §4 items 1 to 5 | The example host runs a job itself in spex's own tests; 0.1.0 is tagged |

Phase 1 can start now on spex `ae71444`. Only phase 3 needs the tag.

**Testing without NMRPipe:** hosted CI does not build the image, to avoid downloading it on every run. CI covers recipes, script text, staging, the proxy, authorisation and registration with a stub engine. Tests marked `nmrpipe` run locally and before each release, and are reported as skipped, not passed.

## 7. Risks

| Risk | Response |
| --- | --- |
| Shell text from a data set or client reaches a script | Fixed in spex; allowed fields, own paths and a regression test in resoFlow; container without network or capabilities |
| Wrong spectrum that looks plausible | §5.5 checks, exact-match tests, the user sees the result before it is added |
| A fault in spex's path checks exposes another user's files | One process per request, `view` only, one run folder as data root, route allow-list. For stricter separation, run it in a container. |
| spex interfaces still changing (the conversion page was rebuilt within a day, no tag yet), and a provider of our own is not a documented use | Pin one version for package and server; keep spex types behind `services/processing/`, `lib/spexProvider.ts` and `lib/spexProcessing.ts`; test the provider against the pinned package; ask spex for §4 item 3 |
| NMRPipe version differences | Record the version with each run; repeat the exact-match tests on upgrade |
| macOS | Containers there run Linux, so they need a Linux build of NMRPipe. Test before claiming support. |
| Disk use | Delete staged and intermediate files after success |

## 8. Decisions

Made on 2026-12-24.

1. **NMRPipe comes in a container image that downloads it from the official source** when it is built. Nothing of NMRPipe is in resoFlow's source.
2. **A new run starts with carriers from water and the recorded sample temperature**, which is also spex's default. The user can choose `O1/BF1` in the form, for example to match earlier spectra.
3. **Users never edit scripts.** They fill in values, and spex validates them.
4. **TRACT is out of scope.** It is not pseudo-3D and resoFlow does not cover it.
5. **Processing happens in spex's window only** (2026-12-28). resoFlow's own form for it, the separate views of FIDs and spectrum and the button for automatic phasing are gone. The indirect axis is phased by hand.
