# Raw spectrum processing

!!! note "Experimental"
    Off by default (`RESOFLOW_ENABLE_PROCESSING`); the installer option below turns it on. This page is about running it. For using it, see [Processing raw data](../user-guide/raw-data-processing.md).

resoFlow can turn a raw Bruker pseudo-3D experiment (relaxation, CPMG or CEST) into a processed spectrum, ready for peak fitting. Two programs do the work:

| Program | What it does | Where it runs |
| --- | --- | --- |
| [spex](https://github.com/debadutta-patra/spex) | Reads the Bruker parameters, writes the NMRPipe scripts, checks every value in them, and serves the finished spectrum to the viewer | In the API container, for the length of one request. Its viewer runs in the browser. |
| [NMRPipe](https://www.ibbr.umd.edu/nmrpipe/) | Runs the scripts | In its own container, one per job |

## Turning it on

Run the installer with one more option:

```bash
./deploy/install.sh --with-nmrpipe
```

It builds the NMRPipe image, which downloads about 230 MB from NMRPipe's official site, sets `RESOFLOW_ENABLE_PROCESSING=true` and starts the services. If the image cannot be built, the installer stops before it changes anything. In a terminal, the installer also asks about it. The **Process Raw Data** button then appears on every project's **Spectra** tab.

On an existing install, give the same port, network and data directory options as before. See [Updating resoFlow](updating.md). If its images are older than this feature, rebuild them first with `./containers/build.sh`.

Later runs of the installer keep the setting. To turn the feature off, set `RESOFLOW_ENABLE_PROCESSING=false` in `~/.config/resoflow/resoflow.env` and run `resoflow restart`.

`./containers/build.sh --only-nmrpipe` builds the image again, for example after a new NMRPipe version.

## NMRPipe is downloaded, not shipped

NMRPipe is not part of resoFlow's source code, its offline bundle or any registry. The image is built on your machine with NMRPipe's own installer, and stays there. Do not push it to a public registry.

For a machine without internet access, build the image elsewhere and copy it:

```bash
podman save localhost/resoflow-nmrpipe:latest | gzip > resoflow-nmrpipe.tar.gz
```

```bash
podman load -i resoflow-nmrpipe.tar.gz
```

Then run the installer with `--with-nmrpipe`. It uses the image it finds.

The downloads are compared with the checksums in `containers/images.env`. When NMRPipe publishes a new version the build stops with a checksum error. To accept the new version, check that it is expected, then update `NMRPIPE_SHA256SUMS`. An empty value accepts any download.

If you publish spectra processed this way, cite NMRPipe: F. Delaglio, S. Grzesiek, G. W. Vuister, G. Zhu, J. Pfeifer and A. Bax, *J. Biomol. NMR* **6**, 277–293 (1995).

## What users can change

Users fill in a form; they can read the scripts but not edit them. resoFlow accepts only the listed fields, spex checks the values and writes the scripts, and the worker runs the stored text. Scripts sent by a client are refused.

**Process in spex** shows spex's own processing form instead of resoFlow's. It sends the same values to the same route, so the same rules apply. Its script editor and everything else that runs or writes files is left out, and the server offers no route for it.

The values of a processed run can be applied to other experiments. They pass the same checks again for each one.

Carrier positions are calculated from the water signal at the sample temperature recorded in the data. Users can choose the recorded transmitter frequencies instead.

## How a job is contained

The raw data are copied into the project first, so the original folder is only read. Each job then runs in a container without network access or capabilities. The only project folder it can see is the one for that run.

## Files

Each run has a folder `processing/<run-uuid>/` in the project. See [Project files](../reference/project-layout.md). The copied raw data and the intermediate files are removed when the spectrum is registered; the scripts, the log and `recipe.json` stay.

## When something goes wrong

| Message or symptom | Cause |
| --- | --- |
| 404 on every processing route | `RESOFLOW_ENABLE_PROCESSING` is not `true` |
| The message mentions `build.sh --nmrpipe` | The NMRPipe image is missing. Run the installer with `--with-nmrpipe` |
| "the offline bundle does not contain NMRPipe" | Copy the image to the machine as described above, then run the installer again |
| A job stays `PENDING` | The worker does not listen to the `processing` queue. Run the installer again |
| "planes" fewer than expected | The experiment was stopped early, or the number of points was changed in the form |
