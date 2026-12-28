# Packages that are not on npm

## `spex-viewer-<version>-<commit>.tgz`

The spectrum viewer of the processing page: `@spex/viewer` from
[spex](https://github.com/debadutta-patra/spex) (MIT or Apache-2.0), built from the commit in the
file name. It has to be the commit in `SPEX_COMMIT` of `containers/images.env`, because viewer and
server speak the same version of spex's API (`backend/tests/test_deploy_scripts.py` compares them).

To update it, in a clean checkout of spex at the new commit:

1. Build the package with `pnpm install && pnpm build:wasm && pnpm build:viewer` (needs Rust, pnpm
   and `wasm-bindgen-cli`; see `docs/EMBEDDING.md` there).
2. Copy `packages/spex-viewer/dist/spex-viewer-<version>.tgz` here with the first seven characters
   of the commit in its name, and delete the old file.
3. Run `npm install ./vendor/spex-viewer-<version>-<commit>.tgz` in `frontend/`.
4. Set `SPEX_COMMIT` in `containers/images.env`, then run the frontend tests and
   `backend/tests/test_processing_nmrpipe.py`.
5. Open a run at **2. Process**. `SpectrumPanel.css` and `SpexProcessing.css` hide the
   script editor and other parts by test id and title, which may have changed. Execute, cancel and
   phase once, with the phasing row (it must be open from the start: `PHASING_KEYS` in
   `SpexProcessing.tsx` presses its key) and with **Auto** in the X phase menu, fold the panel, and look at the other steps and back.
