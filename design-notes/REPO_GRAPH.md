# resoFlow — Repository Graph

Structural index for navigating without reading whole files. Paths are repo-relative.
Companion to `CLAUDE.md`. Regenerate when routers, services, or the plugin set change.

---

## 1. Module Dependency Graph

### 1.1 System data flow

```mermaid
graph TD
    Browser["React SPA (frontend/src)"]
    Caddy["Caddy :8080<br/>containers/Caddyfile"]
    API["FastAPI app.main<br/>uvicorn :8000"]
    Redis[("Redis :6380<br/>Celery broker+backend")]
    PG[("Postgres :5433<br/>SQLite fallback")]
    Worker["Celery workers<br/>app.celery_app"]
    Podman["Ephemeral Podman container<br/>resoflow-chemex"]
    Disk[("Project directory on host<br/>project.json · spectra · Output/")]

    Browser -->|"/api, /auth · JWT bearer"| Caddy --> API
    API -->|SQLAlchemy| PG
    API -->|".delay() enqueue"| Redis --> Worker
    Worker -->|status/progress writes| PG
    Worker -->|podman run · host↔container paths| Podman
    Podman -->|"Output/ tree"| Disk
    Worker -->|parse tree| Disk
    API -->|read results · stream logs| Disk
```

Queue split (`app/celery_app.py` → `task_routes`):

| Queue | Tasks |
|---|---|
| `chemex` | `cest_tasks.run_cest_analysis_task`, `cpmg_tasks.run_cpmg_analysis_task`, `exchange_tasks.run_exchange_analysis_task`, `test_run.run_test_fit_task` |
| `peakfit` | `service.fit_cluster_task`, `service.compile_results_task` |
| `processing` | `processing.tasks.run_processing_stage_task` |
| `stats` | `relaxation_tasks.run_relaxation_analysis_task`, `reporting.tasks.generate_report_pdf_task`, `reporting.tasks.export_plots_zip_task`, `results_bundle.tasks.ingest_results_task`, `results_bundle.tasks.prebuild_artifacts_task` |

### 1.2 Backend module imports

```mermaid
graph TD
    main["app/main.py"]
    celery["app/celery_app.py"]
    subgraph Routers
        r_auth["routers/auth"]
        r_proj["routers/projects"]
        r_dash["routers/dashboard"]
        r_fs["routers/fs"]
        r_pf["routers/peak_fitting"]
        r_an["routers/analysis"]
        r_ansub["routers/analysis_statistics + analysis_grid"]
        r_cpmg["routers/cpmg"]
        r_exch["routers/exchange"]
        r_chemex["routers/chemex"]
        r_insp["routers/inspection"]
        r_sdm["routers/sdm"]
        r_cap["routers/capabilities"]
        r_exp["routers/experiments"]
        r_admin["routers/admin"]
        r_struct["routers/structure"]
        r_proc["routers/processing"]
        deps["routers/deps.py"]
    end
    subgraph Core
        models["models.py"]
        schemas["schemas.py"]
        sec["security.py"]
        db["database.py"]
    end
    subgraph Fitting["services/fitting"]
        svc["service.py (peak fit tasks)"]
        io["io.py + fitting.py + lineshapes.py"]
        runner["chemex_runner.py"]
        registry["chemex_registry.py"]
        emitter["method_emitter.py"]
        cest_t["cest_tasks.py"]
        cpmg_t["cpmg_tasks.py"]
        exch_t["exchange_tasks.py"]
        cpaths["config_paths.py (confines configs)"]
        launch["launchers/ (local · podman · slurm stub)"]
        sdmrun["sdm_runner.py + sdm_sources.py"]
        relax_t["relaxation_tasks.py"]
        relax["relaxation*.py (noise/sampling/uncertainty)"]
        stats_e["statistics_engine.py"]
        spin["spin_system.py"]
        cout["chemex_output/ (parser · grid · statistics_dir)"]
    end
    subgraph Reporting["services/reporting"]
        unc["uncertainty.py"]
        kin["kinetics.py"]
        prov["provenance.py"]
        rmodel["model.py"]
        render["render.py (Jinja→WeasyPrint)"]
        figs["figures.py + plot_styles.py"]
        rgen["report_generator.py"]
        rtasks["tasks.py"]
    end
    subgraph Structure["services/structure"]
        svspec["view_spec.py (versioned spec + migration)"]
        smap["mapping.py (parse · numbering · status · offset)"]
        smet["metrics.py (metric catalogue)"]
        sexp["exporters/ (payload · pymol · chimerax · csv · bfactor · bundle)"]
    end
    subgraph Processing["services/processing"]
        pruns["runs.py (run state · registration)"]
        precipe["recipe.py + lists.py + staging.py + checks.py + phasing.py + replacement.py"]
        pspex["spex_server.py (spex-server per request)"]
        ptask["tasks.py + engine.py (NMRPipe container)"]
    end
    subgraph Shared
        pa["services/path_auth.py (grants · audit)"]
        pu["services/path_utils.py"]
        insp["services/inspection/"]
        sdmcore["services/sdm/ (physics · mapping)"]
        rb["services/results_bundle/"]
        js["services/json_sync.py"]
        lp["services/log_parser.py"]
    end
    zip["services/export/zip_export.py"]
    plotexp["services/export/plot_export.py"]

    main --> r_auth & r_proj & r_dash & r_fs & r_pf & r_an & r_cpmg & r_exp & r_admin
    main --> r_struct & r_ansub & r_exch & r_chemex & r_insp & r_sdm & r_cap & r_proc
    r_proc --> pruns & precipe & deps
    pruns --> pspex & precipe & pa
    celery --> ptask --> pruns & pa
    r_struct --> smap & smet & svspec & sexp & deps
    smap --> spin & pu
    sexp --> smap & smet & svspec
    Routers --> deps --> models & sec & db
    deps --> pa --> pu
    r_auth & r_admin --> pa
    r_exch --> exch_t & insp & cpaths
    r_an & r_cpmg & r_insp --> cpaths --> pa
    r_insp --> insp
    r_sdm --> sdmrun --> sdmcore
    r_an & r_struct & r_chemex --> rb
    celery --> svc & relax_t & cest_t & cpmg_t & exch_t & rtasks & rb
    celery --> runner

    r_pf --> svc --> io & js
    r_proj --> js --> pu
    r_fs --> pu
    r_exp --> registry
    r_cpmg --> registry & cpmg_t & spin
    r_an --> emitter & relax_t & cest_t & rmodel & render & rgen & rtasks & zip & plotexp & stats_e & spin & pu

    cest_t --> runner & cout & pu
    cpmg_t --> cest_t & runner & cout
    exch_t --> runner & cout
    cest_t & cpmg_t & exch_t --> cpaths & pa & rb
    runner --> launch
    relax_t --> relax & stats_e & pu
    runner --> pu
    cout --> spin

    unc --> cout & stats_e
    rmodel --> unc & kin & prov & stats_e
    render --> rmodel & figs
    rgen --> rmodel & render
    rtasks --> rgen
    zip --> cout & unc & kin & prov & rgen & cpaths
    plotexp --> rmodel & figs & unc
    kin --> unc
    figs --> stats_e
```

### 1.3 Frontend module graph

```mermaid
graph TD
    mainx["main.tsx"]
    theme["context/ThemeContext"]
    app["App.tsx (routes)"]
    auth["context/AuthContext"]
    runs["context/RunsContext"]
    api["services/api.ts (axios + JWT)"]
    plugins["plugins/cestPlugin · cpmgPlugin · exchangePlugin"]
    reg["lib/experimentPlugin.ts (registry)"]

    dash["pages/Dashboard"]
    proj["pages/ProjectDetails"]
    spec["pages/SpectraAnalysis"]
    det["pages/AnalysisDetails"]
    rep["pages/AnalysisReport"]
    adm["pages/AdminDashboard"]
    sview["pages/StructureViewer"]
    proc["pages/ProcessingRuns · ProcessingRun"]

    am["components/AnalysisManager (relaxation)"]
    cest["components/CestAnalysisManager"]
    cpmg["components/CpmgAnalysisManager"]
    exch["components/ExchangeAnalysisManager"]
    editors["hooks/useParameterEditor · useMethodEditor<br/>parameters/ParametersTab · methods/MethodsTab"]

    subgraph Lib["lib/ — pure, unit-tested"]
        mtoml["methodToml · methodConfig · methodValidation · methodTemplates"]
        ptoml["parameterToml · parameterConfig · parameterValidation · parameterSymbols"]
        ctoml["cpmgConfig · cpmgReduction · cpmgDiagnostics"]
        misc["spinSystem · unitRegistry · uncertaintyFormatter · residueExclusion · compatibility · fileBrowser"]
    end

    subgraph StructUI["Structure viewer"]
        sui["components/structure/*<br/>StructureViewer · Structure3D · table · chart<br/>mapping · colour · view · saved views · export"]
        vspec["lib/viewSpec (ViewSpec · migration · reconcile)"]
        scol["lib/structureViewer (colour resolver · status · bars)"]
        sside["lib/legend · sequenceTrack · structureExport"]
    end

    mainx --> theme --> app
    mainx --> plugins --> reg
    app --> auth --> api
    app --> runs --> api
    app --> dash
    app -.->|lib/lazyPage| proj & spec & det & rep & adm
    det --> am & cest & cpmg & exch
    cest & cpmg & exch --> editors
    cest & cpmg & exch --> plugins
    editors --> mtoml & ptoml & api
    dash & proj & spec & rep --> api
    cest --> mtoml & ptoml & misc & api
    cpmg --> ctoml & misc & reg & api
    exch --> misc & reg & api
    am --> misc & api
    cest & cpmg --> shared["components/methods · parameters · grid"]
    cpmg --> cpmgsub["components/cpmg/*"]
    cest --> cestsub["components/cest/*"]
    exch --> exchsub["components/exchange/*"]
    cest & cpmg & exch --> chemexui["components/chemex/*<br/>run bar · results layout · plots · residue table"]
    spec --> specui["components/peakfit/*<br/>information · viewer · log · results"]
    am --> amsub["components/relaxation/*"]
    am & sdm & chemexui & specui --> anaui["components/analysis/*<br/>header · step bar · cards · residue table · log"]
    det --> sdm["components/SdmAnalysisManager"] --> sdmsub["components/sdm/*"]
    app -.-> sview --> sui
    sui --> vspec & scol & sside & api
    sui -.-> molstar["molstar 5.x<br/>(lazy chunk)"]
    app -.-> proc --> procui["components/processing/*<br/>forms · log · SpectrumPanel · SpexProcessing"] --> api
    procui --> proclib["lib/processing · spexProvider · spexProcessing"]
    procui -.-> spexv["@spex/viewer (vendored)<br/>(lazy chunk)"]
```

---

## 2. Call & Interface Matrix

### 2.1 Entry points

| Module | Exports | Depends on | Consumed by |
|---|---|---|---|
| `backend/app/main.py` | `app` (FastAPI), `GET /api/health` (`{"status":"ok"}`), `RESOFLOW_TRUSTED_HOSTS`, `RESOFLOW_ENABLE_API_DOCS` | all routers, `database.init_db`, `path_auth.PathAuthError` | uvicorn, Caddy |
| `backend/app/celery_app.py` | `celery_app`, worker signals | `database.engine`, `chemex_runner.reap_orphaned_chemex_containers` | all `@celery_app.task` modules |
| `backend/app/database.py` | `engine`, `SessionLocal`, `Base`, `get_db`, `init_db` | env `DATABASE_URL` | models, routers, tasks |
| `backend/app/security.py` | `get_current_user`, `create_access_token`, `verify_password`, `get_password_hash`, `dummy_password_hash`, `SECRET_KEY` (validates `User.token_version`) | env `SECRET_KEY`, `models` | every router, `zip_export` |
| `frontend/src/main.tsx` | — | `ThemeProvider`, plugin side-effect imports | Vite |
| `frontend/src/App.tsx` | `App` | `AuthProvider`, `RunsProvider`, `Login`/`Register`/`Dashboard`; the other pages through `lib/lazyPage` (one chunk each) | `main.tsx` |

### 2.2 Routers (all under `backend/app/routers/`)

| Module | Prefix | Key endpoints | Depends on |
|---|---|---|---|
| `auth.py` | `/auth` + `/api/auth` | register (8–72 B password validation, toggleable), login (OAuth2 password → JWT with `tv`), logout and `/change-password` (`token_version` bump), per-IP limiter plus per-account failed-password limit, audited events | `security`, `models`, `path_auth.record_audit_event` |
| `projects.py` | `/api/projects` | CRUD, `/import`, spectra CRUD, `/{p}/spectra/{s}/data` | `deps`, `json_sync`, `path_auth`, `path_utils` |
| `dashboard.py` | `/api/users/me` | `/dashboard`, `/runs/active`, `/runs/{uuid}/cancel` | `models`, `chemex_runner.cancel_chemex_job` |
| `fs.py` | `/api/fs` | `/browse`, `/read` (5 MB cap), `/mkdir`, `/validate` | `path_auth`, `path_utils`, `SENSITIVE_PATTERNS` |
| `peak_fitting.py` | `/api/projects/{p}/spectra/{s}/fitting` | `/run`, cluster preview/recluster, single-cluster fit, PDF export, `/results` (marks lost peaks), `/results/planes` (axis + residuals), `/results/clusters/{c}/planes/{n}` (data, model, residuals) | `fitting.service`, `cluster_surfaces`, `fit_check`, `plane_axis`, `json_sync`, `path_auth` |
| `analysis.py` | `/api/projects/{p}/analysis` (+`/analysis` report router) | analysis CRUD, CEST/relaxation run + cancel, method/parameter TOML, statistics, report HTML/PDF, scoped async status polling, ZIP export | `method_emitter`, `cest_tasks`, `relaxation_tasks`, `reporting.*`, `export.*`, `statistics_engine`, `path_auth` |
| `cpmg.py` | `/api/projects/{p}/analysis` | `/{a}/cpmg/config`, run, profiles, diagnostics | `chemex_registry`, `cpmg_tasks`, `cpmg_reduction`, `spin_system` |
| `exchange.py` | `/api/projects/{p}/analysis/{a}/exchange` | combined CEST + CPMG: `/generate`, `/config`, `/profiles`, `/run`, `/stop`, `/logs`, `/restore`, `/preflight` | `exchange_tasks`, `experiments/*_builder`, `cest_sources`, `config_paths` |
| `analysis_statistics.py` | `/api/projects/{p}/analysis/{a}/statistics` | `/summary`, `/histogram`, `/joint-distribution`, `/plots/{method}`, `/download/replicates` | `analysis_paths`, `path_auth` |
| `analysis_grid.py` | `/api/projects/{p}/analysis/{a}/steps/{step}/grid` | grid summary, `/1d`, `/2d`, `/plots/{file}` | `analysis_paths`, `json_utils` |
| `inspection.py` | `/api/projects/{p}/analysis/{a}/inspection` | `/cest/one-state`, `/cpmg/screening` | `services/inspection/*`, `config_paths` |
| `sdm.py` | `/api/projects/{p}/analysis/{a}/sdm` | `/run`, `/results`, `/export.csv`, `/report` | `sdm_runner`, `sdm_sources`, `services/sdm/schemas`, `features` |
| `capabilities.py` | `/api/capabilities` | enabled optional features | `features.capabilities` |
| `experiments.py` | `/api/experiments` | ChemEx module registry + schemas | `chemex_registry` |
| `chemex.py` | `/api/chemex/models`; `/api/projects/{p}/analysis/{a}/chemex`; `/api/projects/{p}/analysis/{a}/methods/validate` | model catalog (auth); **`/methods/validate` = the single ChemEx-backed method validation** (errors with step/field/span, per-step resolved roles, per-axis search) with `/chemex/validate` as its run-pre-flight alias; `/parameters/inspect`, `/step-timings`, `/last-run-method` (all ownership-checked via `deps.get_analysis`) | `chemex_workspace`, `method_resolution`, `resoflow.chemex_api.roles` / `.session` |
| `admin.py` | `/api/admin` | `/users` list/status (admin changes audited)/password (revokes JWTs)/principal/effective-roots/delete, `/grants`, `/groups`, `/audit/paths` (superuser control plane only) | `security`, `models`, `path_auth` |
| `structure.py` | `/api/projects/{p}/structure` | files (list/chunked upload ≤100 MB/download/delete/fetch by RCSB or UniProt id), `/files/{name}/chains` (chains **and models**), `/sources`, `/metrics`, `/mapping`, `/auto-offset`, `/settings` (ViewSpec + saved views), `/export/{pymol,chimerax,csv,bfactor,bundle}` | `services/structure/*`, `features.structure_viewer_enabled`, `path_auth` |
| `processing.py` | `/api/projects/{p}/processing` | runs (list/create/get/delete), `/{run}/conversion-defaults`, `/convert`, `/processing-defaults`, `/process`, `/find-phases`, `/cancel`, `/log`, `/scripts` (read-only), `/register`, `/replace-spectrum`, `/related-experiments`; create takes `values_from` + `start` | `services/processing/{runs,reuse}`, `features.processing_enabled` |
| `processing_viewer.py` | `/api/projects/{p}/processing/{run}/viewer/api/v1` | the reads spex's viewer needs, nothing else: `/health`, `/spectra/open` (`spectrum.ft2` and the FID series only), `/spectra/{id}` + `/plane`, `/slice1d`, `/header`, `/projection`; one short-lived spex per request | `services/processing/{runs,spex_server}` |
| `deps.py` | `get_project`, `get_spectrum`, `get_analysis`, `get_processing_run`, `bind_auth_context`, `authorize_or_http`, `authorized_run_dir`, `require_project_dir` | `models`, `security`, `database`, `path_auth` (no superuser dataplane override in `multi_user`) | **every** resource router |

### 2.3 Fitting services (`backend/app/services/fitting/`)

| Module | Exports | Depends on | Consumed by |
|---|---|---|---|
| `service.py` | `dispatch_fitting_job`, `fit_cluster_task`, `compile_results_task`, `preview_clusters`, `recluster_peaks`, `export_clusters_pdf` | `io`, `fitting`, `lineshapes`, `json_sync` | `routers/peak_fitting` |
| `worker_status.py` | `SharedAnswer` (one question to the workers at a time, shared by all requests, with a time limit), `held_task_ids`, `broker_connection`, `Unanswered` | `celery_app` | `job_liveness`, `stop_run`, `routers/dashboard` |
| `job_liveness.py` | `PeakFitTaskProbe` (does Celery still hold tasks of a job), `is_quiet` | `celery_app`, `service`, `worker_status` | `routers/dashboard` |
| `io.py` | `Peaklist`, `PeaklistFormat`, `Pseudo3D`, `StrucEl` | `utils`, `fitting`, nmrglue | `service`, `plotting` |
| `fitting.py` / `lineshapes.py` | lineshape models, `make_mask`, fit drivers | `constants` | `service`, `io` |
| `cluster_surfaces.py` | `cluster_surface`, `peak_residuals`, `spectrum_noise`: data, model and residuals of a saved fit, rebuilt from `peak_fitting` JSON and the spectrum | `io`, `fitting`, `lineshapes`, nmrglue | `routers/peak_fitting`, `service` |
| `fit_check.py` | `peak_problem`, `mark_problems`: planes in which a fit lost its peak, found from the saved rows when they are read | — | `routers/peak_fitting` |
| `plane_axis.py` | `plane_axis`: offset, CPMG frequency or delay of each plane, `None` when the list does not match | `experiments/{cest,cpmg}_builder`, `relaxation` | `routers/peak_fitting` |
| `chemex_runner.py` | `run_chemex_job`, `cancel_chemex_job`, `is_chemex_container_running`, `reap_orphaned_chemex_containers`, `get_chemex_image_info` | `path_utils`, podman CLI/socket | `cest_tasks`, `cpmg_tasks`, `celery_app`, `dashboard` |
| `launchers/` | `get_launcher`, `Launcher`, `JobHandle`, `JobState`, `LocalLauncher` (no sandbox, secrets stripped from env), `PodmanLauncher` | podman CLI/socket, `resoflow.chemex_api` | `chemex_runner` |
| `chemex_registry.py` | `get_chemex_module_registry`, `get_module_schema`, `resolve_module_name` | chemex pydantic models (introspection) | `routers/experiments`, `routers/cpmg` |
| `method_emitter.py` | `emit_method_toml`, `parse_method_toml`, `validate_method_config`, `MethodConfigModel` | pydantic | `routers/analysis` |
| `cest_tasks.py` | `run_cest_analysis_task`, `_update_experiment_toml_exclusions`, `_parse_chemex_output` | `chemex_runner`, `run_backup`, `chemex_output`, `path_utils` | `routers/analysis`, `cpmg_tasks` |
| `run_backup.py` | `backup_run`, `restore_run`: the previous run of an analysis (output, bundle, log, run record), kept and swapped back as one | `run_dirs`, `results_bundle.fingerprint` | `cest_tasks`, `cpmg_tasks`, `exchange_tasks`, `routers/{analysis,cpmg,exchange}` |
| `continue_run.py` | `continue_run`, `ContinueRunError`: a new analysis from the `restart.toml` of a finished one; copies its input files and moves every path in them, the config and `analysis.parameters` to the new run folder | `run_dirs`, `config_paths`, `config_normalizer`, `path_auth` | `routers/analysis` |
| `stop_run.py` | `stop_run`, `stop_reply`, `note_stop_in_log`: asks the worker to end the run of an analysis (`cancel_requested`, seen by `wait_for_job`) and waits for it; closes a run no worker has | `chemex_runner`, `celery_app`, `worker_status` | `routers/{analysis,cpmg,exchange,dashboard}` |
| `cpmg_tasks.py` | `run_cpmg_analysis_task` | `cest_tasks` helpers, `chemex_runner`, `chemex_output` | `routers/cpmg` |
| `exchange_tasks.py` | `run_exchange_analysis_task` | `chemex_runner`, `chemex_output`, `config_paths` | `routers/exchange` |
| `sdm_runner.py` / `sdm_sources.py` | `run_mapping`, `run_multifield_mapping`, `apply_exclusions`, `build_csv`; `build_dataset`, `load_rate_series`, `align_datasets` | `services/sdm/*` | `routers/sdm` |
| `relaxation_tasks.py` | `run_relaxation_analysis_task` | `relaxation`, `relaxation_noise`, `relaxation_sampling`, `relaxation_uncertainty` | `routers/analysis` |
| `relaxation.py` | `get_relaxation_times`, `validate_relaxation_spectrum`, `extract_peak_intensities_from_results`, `fit_exponential_decay` | `path_utils` | `relaxation_tasks`, `routers/analysis` |
| `statistics_engine.py` | `compute_parameter_summary`, `compute_parameter_histogram`, `compute_joint_2d_distribution`, `compute_correlation_matrix`, `save_replicates_npz`, `save_mcmc_chains_npz`, `load_replicates_or_fallback`, `clean_param_name` | numpy/scipy, `param_canonicalizer` | `reporting.uncertainty`, `reporting.model`, `figures`, `routers/analysis` |
| `spin_system.py` | `SpinSystemKey` (`.parse`, ordering) | — | `chemex_output.parser`, `chemex_parser`, `cest_tasks`, routers |
| `chemex_output/` | `parse_output_tree`, `parse_grid_directory`, `compute_1d_profiles`, `compute_2d_surface`, `RunResult`, `StepResult`, ~30 pydantic models | `spin_system`, TOML/TSV readers | `reporting.uncertainty`, `export.*`, `cest_tasks`, `cpmg_tasks` |
| `param_catalog.py` | `get_method_parameter_catalog`, `method_parameters_response` | — | `method-parameters` routes in `routers/analysis`, `routers/cpmg`, `routers/exchange` (single catalogue) |
| `config_normalizer.py` | `normalize_chemex_config`, `merge_chemex_config` | — | CEST/CPMG/EXCHANGE config GET/PUT/run routes, `*_tasks`, `chemex_parser`, `run_dirs` |
| `config_paths.py` | `confine_config_paths`, `check_experiment_toml`, `check_run_inputs`, `read_experiment_toml` | `path_auth` | CEST/CPMG/exchange config save, load and run; `*_tasks`, `chemex_workspace`, `cest_sources`, `zip_export` (keeps data files inside the project) |
| `run_dirs.py` | `chemex_run_dir`, `chemex_config_path`, `load_chemex_config`, `is_chemex_analysis_type` | `path_utils`, `config_normalizer` | parameter inheritance (`routers/analysis` source-parameters / compatible-sources) |
| `cpmg_reduction.py` / `cpmg_diagnostics.py` | `compute_r2eff_profile`, `compute_rex_and_flatness`, `estimate_delta_omega_fast_exchange`, `evaluate_cpmg_identifiability` | numpy | `routers/cpmg` (mirrored in `lib/cpmgReduction.ts`) |

### 2.4 Structure viewer (`backend/app/services/structure/`)

Feature-flagged by `RESOFLOW_ENABLE_STRUCTURE_VIEWER` (`features.py`); every route 404s when off.

| Module | Exports | Depends on | Consumed by |
|---|---|---|---|
| `mapping.py` | `parse_structure_file` (model-aware), `list_structure_models`, `map_nmr_to_structure`, `auto_detect_offset`, `get_nmr_residues_from_analysis`, `get_metric_values`, `residue_number`, `sequence_residue_type`, `has_label_numbering`, `MappedResidue` (incl. `status`, `type_match`) | `spin_system`, `results_bundle.store`, `routers.analysis._get_analysis_run_dir` | `routers/structure`, `exporters/payload` |
| `metrics.py` | `build_metric_catalogue`, `EXCHANGE_METRICS` (each with `signed`/`sign_defined`), `expand_exchange_metrics` + `find_exchange_metric` (the only link between a metric key and a parameter), `determine_metric_scope` | `chemex_output.models`, `param_canonicalizer` | `routers/structure`, `mapping`, `exporters/payload` |
| `view_spec.py` | `ViewSpec` (+ section models, `SavedView`, `CameraSpec`), `VIEW_SPEC_VERSION`, `load_view_spec`, `load_saved_views`, `migrate_legacy_settings`, `to_legacy_settings`, `format_view_spec_dict` | pydantic | `routers/structure`, `exporters/*` |
| `exporters/__init__.py` | `EXPORTERS` (`pymol` · `chimerax` · `csv` · `bfactor` · `bundle`), `get_exporter`, `resolve_export_payload` | the modules below | `routers/structure` |
| `exporters/payload.py` | `resolve_export_payload(spec, project, db)` — the only reader of the bundle for exports | `mapping`, `metrics`, `view_spec` | exporters |
| `exporters/model.py` | `ResolvedExport`, `ResolvedResidue` (auth + label ids, `status`), `SCRIPT_FORMAT_VERSION` | `view_spec` | every exporter |
| `exporters/colors.py` | `resolve_color_range`, `scale_value`, `normalize_value`, `normalize_magnitude`, `ColorRange` — **Python mirror of the frontend resolver** | — | `payload`, `legend` |
| `exporters/palettes.py` | `Palette`, `get_palette`, `stops_for`, `reverse_stops`, `sample_hex` | — | exporters, `legend` |
| `exporters/camera.py` | `CameraPose`, `pymol_view`, `chimerax_view_matrix`, `pymol_set_view_command`, `chimerax_view_command` | — | `pymol`, `chimerax` |
| `exporters/{pymol,chimerax,csv,bfactor,bundle}.py` | `PyMOLExporter`, `ChimeraXExporter`, `CsvExporter`, `BfactorExporter`, `BundleExporter` (`ScriptExporter.build() -> {filename: bytes}`) | `model`, templates | `EXPORTERS` |
| `exporters/legend.py` | `build_legend_png` | matplotlib | `bundle` |
| `exporters/templates/` | `pymol.pml.j2`, `chimerax.cxc.j2` | Jinja2 | `pymol`, `chimerax` |

### 2.5 Raw spectrum processing (`backend/app/services/processing/`)

Feature-flagged by `RESOFLOW_ENABLE_PROCESSING` (`features.py`); every route 404s when off. Plan: `design-notes/plans/pseudo3d-processing.md`.

| Module | Exports | Depends on | Consumed by |
|---|---|---|---|
| `recipe.py` | `Carriers`, `ConversionForm`, `ProcessingForm` (every field a client may send; unknown fields refused), `Interleave` (experiments in the rows of one 2D: `ConversionForm` then has two axes) | pydantic | `runs`, `schemas` |
| `spex_server.py` | `SpexServer` (starts `spex-server` on loopback with a token for one request, root = the run folder), `spex_binary` | the `spex-server` binary | `runs`, `routers/processing_viewer` (API only, never the worker) |
| `runs.py` | `create_run`, `prepare_conversion`, `prepare_processing`, `submit`, `finish`, `cancel`, `register`, `delete_run`, `read_log` — states change by guarded `UPDATE` on `celery_task_id` | the modules here, `path_auth`, `json_sync` | `routers/processing`, `tasks` |
| `staging.py` / `lists.py` / `checks.py` | `stage_raw_data`; `parse_list`, `pair_with_planes`; `check_fids`, `check_spectrum` | `path_auth`, nmrglue | `runs`, `tasks` |
| `reuse.py` | `reusable_values` (hand edits = used form minus spex's defaults), `snapshot`, `apply_to`, `related_experiments` | `path_auth` | `runs`, `routers/processing` |
| `phasing.py` | `find_phases` (P0 of both axes with the least negative intensity, on one plane), `strongest_plane` | numpy, nmrglue | `runs` |
| `replacement.py` | `candidates` (spectra made from the same raw data, and what stands against replacing each), `move_lists` | `records`, `analysis_paths`, `path_auth` | `runs`, `routers/processing` |
| `acquisition.py` | `recorded_reversed` (TopSpin `REVERSE`), `transform_flags` (`FT -neg`/`-alt` for the indirect axis), `with_flags`, `recorded_carrier` (O/BF) | `path_auth`, `recipe` | `runs`, `reuse` |
| `records.py` | `spectra_processing(db, analysis, run_dir)`: per spectrum values, versions, scripts; part of the report's render key | `models`, `path_auth` | `routers/{analysis,sdm}`, `reporting/tasks`, `results_bundle/tasks` |
| `tasks.py` / `engine.py` | `run_processing_stage_task` (queue `processing`; writes the scripts from the DB); `run_script`, `Stopped` (one throwaway NMRPipe container per script) | podman CLI/socket, `path_utils` | `celery_app` |

### 2.6 Reporting & export

| Module | Exports | Depends on | Consumed by |
|---|---|---|---|
| `reporting/uncertainty.py` | `UncertaintyResolver` (by parameter, residue, field and conditions), `UncertaintySource`, `ParameterStatus`, `ResolvedParameter` | `chemex_output` (incl. `correlations.py`: what ChemEx recorded from the covariance), `param_canonicalizer`, `statistics_engine` | `model`, `render`, `kinetics`, `export/*` |
| `reporting/kinetics.py` | `propagate_derived_kinetics`, `DerivedKineticResult` | `uncertainty` | `model` |
| `reporting/provenance.py` | `extract_report_provenance`, `ReportProvenance` | — | `model`, `zip_export` |
| `reporting/model.py` | `build_report_model`, `resolve_kinetics` (derived kinetics of the report and the archive), `ReportModel`, `ResidueRecord`, `StepReportModel`, `is_param_excluded` | `uncertainty`, `kinetics`, `provenance`, `statistics_engine` | `render`, `report_generator`, `plot_export`, `zip_export`, `routers/analysis` |
| `reporting/render.py` | `render_html`, `render_pdf`, `_make_safe_url_fetcher`, `build_*_data` builders | `model`, `figures`, `plot_styles`, HTML-escaped formatting, Jinja2 + WeasyPrint 70 `URLFetcher` subclass | `report_generator`, `routers/analysis` |
| `reporting/figures.py` / `plot_styles.py` | figure builders, `PALETTE_METADATA`, `OKABE_ITO`, `apply_report_style` | matplotlib, `statistics_engine` | `render`, `plot_export` |
| `reporting/report_generator.py` | `generate_modern_pdf_report`, `ReportBuilder` | `model`, `render` | `tasks`, `zip_export`, `cest_report`, `routers/analysis` |
| `reporting/tasks.py` | `generate_report_pdf_task`, `export_plots_zip_task` | `report_generator`, `path_auth` | `routers/analysis` (queue `stats`) |
| `export/zip_export.py` | `stream_analysis_zip`, `generate_export_token`, `verify_export_token_with_user`, `ChunkedZipStreamer` | `chemex_output`, `uncertainty`, `kinetics`, `report_generator`, domain-separated HMAC subkey (`jti` + `expected_type`) | `routers/analysis` |
| `export/plot_export.py` | `export_all_plots_zip` | `figures`, `model`, `plot_styles` | `routers/analysis` |

### 2.7 Shared backend utilities

| Module | Exports | Notes |
|---|---|---|
| `services/path_auth.py` | `PathAuthContext`, `authorize_path`, `authorize_analysis_task`, `open_project_file`, `open_beneath`, `copy_beneath`, `assert_tree_confined`, `safe_mkdir`, `safe_open_read`, `safe_open_write`, `safe_delete_*`, `record_audit_event` | Fail-closed per-user/group `PathGrant` enforcement, `O_NOFOLLOW`/`dir_fd` operations, `SENSITIVE_PATTERNS`, and audit logging |
| `services/path_utils.py` | `to_container_path`, `to_host_path`, `translate_host_to_container_strict`, `resolve_existing_path`, `get_host_data_root`, `get_container_data_root` | **Only** sanctioned host↔container path translation |
| `services/analysis_paths.py` | `get_analysis_run_dir`, `locate_analysis_run_dir` | Run folder lookup, with the link check in `multi_user` mode |
| `services/results_bundle/` | `ingest_results`, `store.*`, `headline.read_headline` (numbers for lists of analyses), `ingest_results_task`, `prebuild_artifacts_task` | `Output/` parsed once into a bundle that the API, reports and structure viewer read |
| `services/inspection/` | `fit_one_state`, `screen_profile`, `write_experiment_tomls(exps, run_dir)` | Pre-fit CEST and CPMG checks; used by `routers/inspection`, `routers/exchange` |
| `services/sdm/` | `map_dataset`, `map_multifield_dataset`, `SdmConstants` | Spectral density physics, no I/O |
| `services/json_sync.py` | `sync_project_to_json`, `load_project_from_json`, `save_fitting_to_json`, `save_peaktable_to_json` | Writes `<project>/project.json` mirror of DB state |
| `services/log_parser.py` | log tailing/parsing for live run progress | Only consumer: `routers/dashboard` |
| `services/cleanup.py` | stale artifact cleanup | — |
| `resoflow/progress/` | `install`, `uninstall`, `chemex_build`, `verify` | In-process ChemEx progress shim injected into the container run |

### 2.8 Frontend modules

| Module | Exports | Depends on | Consumed by |
|---|---|---|---|
| `services/api.ts` | default axios instance (baseURL + bearer interceptor) | `VITE_API_URL` | every page/component |
| `context/AuthContext.tsx` | `AuthProvider`, `useAuth` | `api` | `App`, all protected pages |
| `components/ChangePasswordModal.tsx` | default component | `api`, `useAuth` (stores the replacement token) | `Navbar` |
| `context/RunsContext.tsx` | `RunsProvider`, `useUserRuns`, `RunItem` | `api`, `useAuth` | `Dashboard`, `RunsPanel`, navbars |
| `context/ThemeContext.tsx` | `ThemeProvider`, `useTheme` | `localStorage`, `prefers-color-scheme` | plot + report components |
| `lib/experimentPlugin.ts` | `ExperimentPlugin` (incl. `endpointFamily`, `ParameterTabCapabilities`), `registerExperimentPlugin`, `getPluginForModule`, `NUCLEUS_INFO`, `getNucleusInfoForModule` | — | `plugins/*`, ChemEx managers, `ParametersTab` |
| `plugins/cestPlugin.tsx` / `cpmgPlugin.tsx` / `exchangePlugin.tsx` | Per-experiment Parameters-tab capabilities (codec, extra globals, re-sync wording, residue-table columns, profile renderer) | `lib/*`, `cpmg/DispersionThumbnail`, `parameters/ProfileThumbnail` | ChemEx managers |
| `hooks/useParameterEditor.ts` / `useMethodEditor.ts` | Shared Parameters/Methods state: raw TOML mode, import, restore/save shape, exclusion, validation, step ops, parameter catalogue fetch | `lib/parameter*`, `lib/method*`, `api` | CEST, CPMG, EXCHANGE managers |
| `components/parameters/ParametersTab.tsx` / `methods/MethodsTab.tsx` | The one Parameters / Methods tab layout used by every ChemEx page | hooks above, `parameters/*`, `methods/*`, `chemex/TomlEditorParts` | ChemEx managers |
| `lib/chemexRun.ts` / `components/chemex/RunStatusBadges.tsx` | `chemexConfigHash`, `findLineage`, `preflightChemexValidation`; stale / config-changed / lineage badges | `api` | ChemEx managers |
| `lib/methodToml.ts` / `methodConfig.ts` / `methodValidation.ts` | `configToToml`, `tomlToConfig`, `MethodConfig`, `Step`, `validateMethodConfig` | — | CEST + CPMG managers, `methods/*` |
| `lib/parameterToml.ts` / `parameterConfig.ts` | `configToToml`, `tomlToConfig`, `ParameterCodec`, `applyExclusionsToExperimentToml`, `ParameterConfig` (the one parameter model for CEST, CPMG and EXCHANGE), `staleResidueKeys`, `startingValuesFromGlobals` | — | `useParameterEditor`, `parameters/*`, managers |
| `lib/measuredRates.ts` | R1/R2 of a relaxation analysis as starting values of `R1_A`/`R2_A`: `applyMeasuredRates`, `clearMeasuredRates`, `fieldNote` | `parameterConfig`, `spinSystem` | `CestAnalysisManager`, `cest/MeasuredRateSelect` |
| `lib/cpmgConfig.ts` / `cpmgReduction.ts` / `cpmgDiagnostics.ts` | CPMG wrappers over the shared codec (canonical `<num>N` keys), `migrateLegacyCpmgParameterConfig`, `peakFitPicks`, `seedCpmgResiduesFromProfiles`, grid apply; `computeR2effProfile`, `evaluateCpmgDiagnostics` | `parameterToml` | `cpmgPlugin`, `CpmgAnalysisManager`, `cpmg/*` |
| `lib/spinSystem.ts` | `SpinSystemKey`, `parseSpinKey`, `sortSpinKeys`, `normalizeResidueKey` | — | residue tables, selectors (mirrors backend `spin_system.py`) |
| `lib/uncertaintyFormatter.ts` / `unitRegistry.ts` / `parameterSymbols.ts` | `formatUncertainty` (PDG rounding), `getUnitDef`, `parseParameterLabel` | — | all results/parameter tables |
| `lib/conditions.ts` / `gridAxis.ts` | `conditionSets`, `atConditions` (values at each temperature or concentration of a step; mirrors `param_canonicalizer.py`); names of grid axes and the method axis behind each | `methodConfig`, `spinSystem` | `lib/{chemexResults,startingValues,parameterConfig,runChecks}`, `chemex/*`, `CpmgResultsTab`, `grid/*`, `methods/GridLandscape` |
| `lib/residueExclusion.ts` / `compatibility.ts` / `fileBrowser.ts` | `isResidueExcluded`, `evaluateRunCompatibility`, browse helpers | — | managers, `InheritParametersModal`, `FileBrowserModal` |
| `components/CestAnalysisManager.tsx` | State, requests and tab switching of a CEST analysis | `hooks/{useCestSetup,useResultsView}`, `methods/*`, `parameters/*`, `chemex/*`, `cest/{CestSetupTab,CestResultsTab,PickCestPanel}` | `AnalysisDetails` |
| `components/CpmgAnalysisManager.tsx` | CPMG equivalent | `hooks/useCpmgSetup`, `cpmg*` libs, `cpmg/{CpmgSetupTab,CpmgDispersionTab,CpmgResultsTab}`, `chemex/*`, shared ChemEx editors | `AnalysisDetails` |
| `components/ExchangeAnalysisManager.tsx` | Combined CEST + CPMG equivalent | `hooks/{useExchangeSetup,useResultsView}`, `exchange/{ExchangeSetupTab,ExchangeResultsTab}`, `chemex/*`, `cest/*`, `cpmg/*`, shared ChemEx editors | `AnalysisDetails` |
| `components/AnalysisManager.tsx` | State and requests of a relaxation analysis (R1/R2/hetNOE) | `lib/{relaxationSetup,relaxationResults,relaxationExport}`, `hooks/{usePlaneTimes,useTableView}`, `relaxation/{SpectraTab,FitParametersTab,RelaxationResultsTab,DecayPlot,SequencePlot}`, `analysis/*` | `AnalysisDetails` |
| `components/SdmAnalysisManager.tsx` | State and requests of a spectral density analysis | `hooks/{useSdmSetup,useTableView}`, `lib/{sdmSteps,spectralDensity}`, `sdm/{SdmSetupPanel,SdmResults,SdmMultiFieldResults,SdmPlots}`, `analysis/*` | `AnalysisDetails` |
| `lib/relaxationSetup.ts` / `relaxationResults.ts` / `sdmSteps.ts` | Saved settings, steps and run checks of a relaxation analysis; its rates, times, summary and decay curve (delays in ms); steps of a mapping | `lib/analysisSteps` | `AnalysisManager`, `SdmAnalysisManager`, `relaxation/*` |
| `components/analysis/*` | Parts of every analysis page; know nothing of ChemEx: `AnalysisHeader`, `AnalysisCard` + `StepBar` (with `StepIcon`), `RunButtons`, `RerunDialog`, `SummaryBar` (with `DownloadAction`), `StatCard`, `ResidueTable`, `ProfileHeading`, `ResidualPlot`, `selectionRing`, `RunLogPanel`, `ResultsNotices`, `SectionTitle`, `KeepGreek` (Greek symbols in capital labels) | `lib/{analysisSteps,download}`, `components/icons`, `SortableHeader` | all `*AnalysisManager`, `pages/SpectraAnalysis`, `chemex/*`, `relaxation/*`, `sdm/*`, `peakfit/*` |
| `lib/download.ts` | `downloadFile` (fetches with the sign-in token; a plain link gets 401), `saveBlob` | `api` | `analysis/SummaryBar`, `lib/relaxationExport` |
| `lib/analysisSteps.ts` / `hooks/{useChemexSteps,useReviewCount,useTableView}` | `chemexSteps` (note and state of every step, which comes next), `runBlockedReason`, `preparedCount`; `runStep`, `isCompleted`, `statusOfUnqueued` for every analysis; `useTableView` holds the sorting and filter of a residue table | `lib/{chemexRun,runProgress}` | analysis managers |
| `lib/fieldColors.ts` / `hooks/useFieldColors.ts` | The one colour list for fields, and the colours a user chose | — | ChemEx managers, plots, review tabs |
| `components/chemex/{ChemexRunBar,ResultsLayout}.tsx` | The frame of the CEST, CPMG and Combined pages: action row and results page (table left, profile right, diagnostics below) | `analysis/*`, `chemex/*` | ChemEx managers, `*ResultsTab` |
| `components/chemex/{ResultsHeader,KineticsCards,ResidueResultsTable,DiagnosticPlots,RunProvenance,StepNotReached}.tsx` | Results parts; `styles.ts` holds their class strings and run status colours | `lib/chemexResults`, `hooks/useResultsView` | `ResultsLayout`, ChemEx managers |
| `components/chemex/{CestProfilePlot,DispersionPlot,ResidueThumbnails}.tsx` | Plots of one residue and the thumbnail grid; `profileTraces.ts` holds the shared traces | `Plot`, `lib/{chemexResults,exchangeResults}` | `*ResultsTab` |
| `lib/chemexResults.ts` / `exchangeResults.ts` | `selectStep`, `stepKinetics`, `orderedResidues`, `residueShifts`, `nearestResiduals`; telling CEST from CPMG experiments and reading CPMG curves | `spinSystem`, `uncertaintyFormatter` | `chemex/*`, `cest/*`, `cpmg/*`, `exchange/*` |
| `components/icons/{NmrIcons.tsx,analysisIconFor.ts}` | Custom theme-aware NMR SVG icon library (17 icons incl. `ResoFlowLogo`, step icons, and per-analysis-type glyphs), `IconTile`, `AnalysisTypeIcon`, `analysisIconFor` | `--icon-*` CSS variables in `index.css` | `StepBar`, `useChemexSteps`, analysis managers, `Layout`, `Login`, `Register`, `ProjectGrid`, `RecentAnalyses`, `ProjectDetails`, `SpectraAnalysis`, `ProcessingRuns`, `StructureViewer` |
| `lib/pageLink.ts` / `hooks/useStepInLink.ts` | Values in the query of the address, written without a history entry: `readLinkParam`, `readLinkChoice`, `writeLinkParam`; `useStepInLink` (open step, `?tab=`), `useChoiceInLink` (only once chosen) | `react-router-dom` | analysis managers, `SpectraAnalysis`, `ProcessingRun`, `AdminDashboard`, `StructureViewer`, `useResidueBrowser` (`?res=`) |
| `lib/lazyPage.tsx` | `lazyPage`: a page fetched when first opened, with a spinner and a *Reload* message when its files are gone | React `lazy` | `App.tsx` |
| `components/CopyButton.tsx` / `lib/clipboard.ts` | `CopyButton` (shows and announces the outcome), `copyText` (Clipboard API, else `execCommand` for plain HTTP) | — | log and TOML panels, report page, `structure/ExportMenu` |
| `components/ModalDialog.tsx` / `lib/openDialog.ts` | `ModalDialog`: the native `<dialog>` behind everything that opens over the page (`onClose`, `locked`, `closeOnBackdrop`, `data-autofocus`; look in `index.css` `.modal-dialog`); `isDialogOpen` for shortcuts on `window` | — | every dialog, `chemex/TomlEditorParts` (`ChemexModalShell`), `SignInAgain`, `useResidueBrowser`, `MethodsTab` |
| `hooks/usePageTitle.ts` | `usePageTitle`: names the browser tab | — | every page |
| `hooks/useRunEnd.ts` | Calls back once when a run ends while the page is open, however it ends | — | CEST and CPMG managers |
| `hooks/usePolling.ts` / `lib/polling.ts` | `usePolling`, `pollWhileVisible`, `afterDelayWhenVisible`: requests that repeat, paused while the tab is hidden | — | analysis managers, processing pages, `SpectraAnalysis` |
| `context/ThemeContext.tsx` / `public/theme.js` | `ThemeProvider`, `useTheme`: the system's theme, or a stored choice (`theme-choice`) that differs from it; `theme.js` applies it before the first drawing | — | every page |
| `components/SortableHeader.tsx` | `SortableHeader`: a column header that sorts, with `aria-sort` | — | `analysis/ResidueTable`, `ResidueParametersTable` |
| `components/Plot.tsx` / `lib/plotTitles.ts` | themed `Plot` wrapper, `PLOT_COLORS`; titles given as plain text become `{ text }`, which Plotly 3 needs; `offsetTitle` for CEST axes | react-plotly, `useTheme` | every chart |
| `pages/StructureViewer.tsx` | Structure page (`/projects/:p/structure`), sized to the space below the two navbars | `components/structure/StructureViewer` | `App.tsx` |
| `components/structure/StructureViewer.tsx` | Orchestrator: file/analysis/step/metric pickers, comparison pane, two-way selection, hover card, sequence track, chart, table, control stack | all `components/structure/*`, `hooks/useStructureViewer` | page |
| `components/structure/Structure3D.tsx` | Mol\* 5.x headless plugin (lazy chunk): model-filtered polymer component, metric colour/size themes, sidechain/probe/label components, camera capture, offscreen PNG with legend | molstar, `lib/structureQueries` (every Mol\* selection, `showModel`), `lib/structureViewer`, `lib/viewSpec`, `lib/legend` | orchestrator |
| `components/structure/{MetricBarChart,ResidueTable,SequenceTrack}.tsx` | Linked views; all colour through `resolveColorSpec` | `lib/structureViewer`, `lib/sequenceTrack`, `Plot` | orchestrator |
| `components/structure/{MappingControls,ColorControls,ViewControls,SavedViews,ExportMenu}.tsx` | Mapping (numbering/chain/model/offset), colour, representation/scene, saved views, exports | `lib/viewSpec`, `lib/structureExport`, `api` | orchestrator |
| `components/structure/{ColorBarLegend,StatusLegend,ResidueHoverCard}.tsx` | Colour bar (also composited into PNG exports), state legend, hover/selection card | `lib/legend`, `lib/structureViewer` | orchestrator / 3D |
| `hooks/useStructureViewer.ts` | View state: loads/saves the ViewSpec, reconciles the saved file against the listing, chains+models, main and comparison mappings, auto-offset | `api`, `lib/viewSpec`, `lib/structureViewer` | structure components |
| `pages/SpectraAnalysis.tsx` | State and requests of a spectrum: its description, the fitting job, the results | `hooks/{useSpectrumViewer,useFitResultsView,usePolling,useStepInLink}`, `lib/{spectrumInfo,spectrumSteps}`, `peakfit/{SpectrumInfoTab,SpectrumViewerTab,FittingLogTab,FitResultsTab}`, `analysis/*` | `App` |
| `hooks/useSpectrumViewer.ts` | Contours, loaded peaks, fitting options, referencing offsets, excluded residues and the fit of one cluster, held by the page | `lib/{clusterFigure,residueExclusion}`, `services/api` | `pages/SpectraAnalysis`, `peakfit/{SpectrumViewerTab,ViewerControls,ContourPlot,LoadedPeaks,ClusterFitCard}` |
| `lib/spectrumInfo.ts` / `lib/spectrumSteps.ts` | Form of a spectrum, what its experiment type still needs, request that saves it; note and state of every step | `lib/analysisSteps` | `pages/SpectraAnalysis`, `peakfit/{SpectrumInfoTab,FittingLogTab}` |
| `components/peakfit/FitResultsTab.tsx` | Peak fitting results: one plane at a time. `PlaneBar`, `PlaneProfile`, `ClusterFigure` (3D/contours, also in the spectra viewer); the table is `analysis/ResidueTable` | `hooks/{useFittedPlanes,useFitResultsView}`, `lib/{peakFitResults,clusterFigure,planeProfile}`, `analysis/*`, `Plot` | `pages/SpectraAnalysis` |
| `pages/ProcessingRuns.tsx`, `pages/ProcessingRun.tsx` | Raw data processing (`/projects/:p/processing[/:run]`): run list; one run with three steps; spex has the page to itself in step 2 and is beside the forms in 1 and 3; log and scripts | `components/processing/*`, `hooks/useProcessingRun` | `App.tsx` |
| `components/processing/{ConvertStep,ProcessStep,RegisterForm}.tsx` | The three steps (values only, no script editing). `ProcessStep` loads the values and opens `SpexProcessing` with them; the other two are forms, with `ConversionFields`, `InterleaveFields` (split of a 2D) and the inputs in `fields.tsx` | `lib/{processing,interleave}`, `api` | run page |
| `components/processing/{NewRunDialog,BatchDialog}.tsx` | Start one run (optionally with another run's values) or several, one request each | `lib/processing`, `api` | runs page, run page |
| `components/processing/SpectrumPanel.tsx` | `@spex/viewer` (vendored, lazy chunk): the spectrum of a finished run, display only | `lib/spexProvider` | run page |
| `lib/spexProvider.ts` | `RunSpectrumProvider`: the viewer's calls → `/viewer/api/v1` with resoFlow's login; the server knows no jobs or file writes. Only this file and `spexProcessing.ts` know spex's calls | `api`, `@spex/viewer` | `SpectrumPanel`, `spexProcessing` |
| `components/processing/SpexProcessing.tsx` | spex's own window, one for all steps of an unfinished run: its processing panel (step 2 only, never closed in spex), phasing row and job log; script editing hidden in its CSS | `lib/spexProcessing`, `@spex/viewer` | `ProcessStep` |
| `lib/spexProcessing.ts` | `ProcessingProvider`: the panel's "script" is the form's values; Execute → `POST …/process`, run status and log → job events; any other script text refused | `lib/spexProvider`, `api` | `SpexProcessing` |
| `lib/viewSpec.ts` | `ViewSpec` types, `DEFAULT_VIEW_SPEC`, `normalizeViewSpec` (lenient), `settingsFromViewSpec`/`viewSpecFromSettings`, `setSection`, `cloneViewSpec`, `reconcileStructureFile`, `structureBasename` | `lib/structureViewer` | hook, components |
| `lib/structureViewer.ts` | Types + the **single colour resolver**: `resolveTransform`, `resolveColorRange`, `resolveColorSpec`, `resolvePalette`, `resolveMagnitudeRange`, `buildBarSeries`, `statusColor`, `residuesAboveThreshold`, `typeMismatches` | — | every structure view, mirrors `exporters/colors.py` |
| `lib/legend.ts` / `lib/sequenceTrack.ts` / `lib/structureExport.ts` | Legend layout+canvas drawing; track cells from the chain range; POST export helpers | `lib/structureViewer`, `api` | components |

---

## 3. Boundary Map

| Boundary | Where crossed | Contract / guardrails |
|---|---|---|
| **Browser ↔ API** | `services/api.ts` → Caddy/Vite proxy → FastAPI | JWT bearer in `Authorization` (revoked via `User.token_version`); Caddy sets CSP + security headers + 105 MB body cap; Caddy passes one verified client address, trusting the outer proxy only when `web-entrypoint.sh` sees `RESOFLOW_TRUST_LOCAL_PROXY=true` (loopback bind); strict CORS methods/headers (`CORS_ORIGINS`); optional `RESOFLOW_TRUSTED_HOSTS` & `RESOFLOW_ENABLE_API_DOCS` |
| **API ↔ Postgres/SQLite** | `database.py` (`engine`, `SessionLocal`) | `DATABASE_URL` normalized to `postgresql+psycopg://`; pool sized so FastAPI + Celery forks stay under `max_connections`; workers dispose the inherited pool on fork |
| **API ↔ Celery/Redis** | `.delay()` from routers; `REDIS_URL` + `REDIS_PASSWORD` | JSON serializer only — pass UUIDs/paths, never ORM objects; Redis authenticated with `--requirepass` in installed pods; queue chosen by `task_routes` |
| **Worker ↔ Podman** | `chemex_runner.run_chemex_job` / `launchers/podman.py` | Deterministically named per-job container launched with `--network=none --cap-drop=ALL --security-opt=no-new-privileges`; cancel via `cancel_chemex_job`; orphans reaped on `worker_ready`; image `RESOFLOW_CHEMEX_IMAGE` (default `localhost/resoflow-chemex:latest`) |
| **Container ↔ host filesystem** | `path_utils.to_container_path` / `to_host_path` | Data root bind-mounted; ChemEx sees container paths only; ChemEx writes `Output.tmp/`, promoted to `Output/` on success; the previous run is moved to `Output_bak/` first (`run_backup.backup_run`) |
| **API ↔ host filesystem (browser)** | `routers/fs.py`, `services/path_auth.py` | In `multi_user` mode, strictly confined to active per-user/group `PathGrant` rows with `O_NOFOLLOW`/`dir_fd` ops; `SENSITIVE_PATTERNS` deny-list; `/read` capped at 5 MB |
| **ChemEx config ↔ filesystem** | `config_paths.py`, `path_auth.open_beneath` | Data files, output folders and TOML `[data]` paths stay inside the project; run folders with links leading out are refused in `multi_user` |
| **Saved ChemEx analysis config** | `config_normalizer.py` | Canonical keys `parameter_config`, `parameter_toml`, `method_config`, `method_toml`, `fit_mode` (+ `rawOverride` inside configs); legacy aliases (`parameterConfig`, `parameters_toml`, `methodConfig`, `fitMode`) are read, never required. Files on disk keep their original keys until next save |
| **DB ↔ on-disk project index** | `services/json_sync.py` | `<project>/project.json` is the portable mirror enabling project import/export |
| **Signed download tokens** | `export/zip_export.py` | Domain-separated HMAC subkey derived from `SECRET_KEY`, random `jti`, expiration-pruned single-use registry, `expected_type` check; report/ZIP routes are the only token-authenticated surface |
| **Form values → NMRPipe scripts** | `services/processing/`, `containers/Containerfile.{spex,nmrpipe}` | Values pass resoFlow's patterns and spex's own checks; script text comes only from spex, is stored in the DB and runs without network in `resoflow-nmrpipe`. That image is built from the official download and never shipped |
| **Third-party scientific stack** | `chemex==2026.9.2` (pinned), nmrglue, lmfit | ChemEx interface is TOML in / `Output/` tree out — parsed only by `chemex_output/`; `.npz` loads use `allow_pickle=False` |
| **ViewSpec ↔ export colour** | `exporters/colors.py` mirrors `frontend/src/lib/structureViewer.ts` | The same range/palette rules on both sides; golden files (`backend/tests/golden/structure_export/`) pin the emitted scripts, so a change to one side fails loudly |
| **Script output ↔ external programs** | `exporters/{pymol,chimerax}.py` | Literal values only (one line per residue, no runtime data); smoke tests run the real `pymol`/`chimerax` when installed, golden files otherwise |
| **App shell ↔ browser cache** | `containers/Caddyfile` | `index.html` (names the hashed bundles) is `no-cache`; `/assets/*` is `immutable` — a cached shell otherwise keeps running an old build against a new API |
| **PDF rendering** | `reporting/render.py`, `pages/AnalysisReport.tsx` | Jinja2 (HTML-escaped) → HTML (`<iframe sandbox>` without `allow-scripts`) → WeasyPrint (`_make_safe_url_fetcher` blocks external URLs & out-of-tree `file://`) |
| **Deployment** | `containers/`, `deploy/` | Podman pod (api/worker/web/postgres/redis) via Quadlet, systemd or launchd; every container has `cap-drop=ALL` + `no-new-privileges` (databases and web get a few back); the worker holds the Podman socket; image digests pinned in `containers/images.env` and the units; `deploy/backup.sh` saves database + settings, project files optional; accepted risks in `docs/administration/security-risks.md`; superseded images swept by `deploy/lib/image_cleanup.sh` (build, restart, install), scoped to `localhost/resoflow-*` and the `io.resoflow.managed` label |

---

## 4. Test Index

| Area | Tests |
|---|---|
| ChemEx I/O | `test_chemex_integration`, `test_chemex_output_protocol`, `test_chemex_parser`, `test_chemex_registry`, `test_chemex_runner`, `test_grid_parser`, `test_method_emitter` (fixtures: `backend/tests/fixtures/chemex_trees/`) |
| Experiment coverage | `test_cest_all_modules`, `test_cpmg_all_modules`, `test_cpmg_reduction` |
| Relaxation | `test_relaxation_pipeline`, `test_relaxation_noise_model`, `test_relaxation_sampling` |
| Statistics / uncertainty | `test_statistics_engine`, `test_statistics_parser`, `test_statistics_endpoints`, `test_uncertainty_resolver`, `test_grid_uncertainty`, `test_covariance_correlations`, `test_condition_sets`, `test_kinetics_propagation` |
| Reporting / export | `test_report_model`, `test_weasyprint_reporting`, `test_figures`, `test_plot_export`, `test_zip_export`, `test_formatting` (golden: `fixtures/golden_reports/`) |
| Security / scoping | `test_fs_security`, `test_dashboard_scoping`, `test_concurrency_pg`, `test_project_import`, `test_path_scoping_matrix`, `test_path_scoping_enforcement`, `test_path_scoping_worker`, `test_webserver_hardening` (accounts, limits, audit), `test_chemex_config_paths` |
| Raw spectrum processing | `test_processing_values` (forms, lists, checks), `test_processing_api` (flow, reuse and batch with stand-ins, both scoping modes), `test_processing_records` (reports, archive), `test_processing_nmrpipe` (marker `nmrpipe`: real spex and NMRPipe, crafted data files; skipped when they are missing) |
| Deployment | `test_deploy_scripts` (installer upgrade, mounts, units, backup; stubbed podman/systemd) |
| Exchange / inspection / SDM | `test_exchange_router`, `test_cest_inspection`, `test_cpmg_screening`, `test_sdm_api`, `test_sdm_mapping`, `test_sdm_multifield` |
| Results bundle | `test_ingest_atomic`, `test_bundle_equivalence`, `test_lazy_migration`, `test_no_reparse_on_get`, `test_report_bundle_cache` |
| Docs in step with code | `test_docs_*` |
| ChemEx config schema | `test_config_normalizer` (legacy key aliases, merge, shared parameter catalogue, cross-experiment inheritance, run dirs) |
| Structure viewer | `test_structure_api` (flag gating, file CRUD), `test_structure_mapping` (numbering auth/label, statuses, ±1000 offsets, models, bundles), `test_structure_view_spec` (migration, leniency, persistence), `test_structure_export_golden` (goldens; colours and widths measured in the real PyMOL, ChimeraX where installed), `test_structure_camera_export`, `test_structure_bfactor_export` |
| Frontend | colocated `src/**/*.test.ts(x)`; DOM tests opt in per file with `@vitest-environment jsdom`; structure viewer has `viewSpec`, `structureViewer`, `legend`, `sequenceTrack` unit tests plus component tests for the orchestrator, saved views, sequence track, mapping controls and hover card |
| CI | `.github/workflows/ci.yml` — non-slow backend suite (blocking) + slow tests (informational), `pip-audit` + `npm audit` (also weekly), frontend lint/test/build, apt-PyMOL export smoke tests, docs build + generated-file check, Pages deploy on `main` |
