Every route the OpenAPI schema exports, grouped by tag. 🔒 marks a route that
requires a bearer token.

222 operations in 19 groups: admin 16, analysis 53, analysis-report 22, auth 8, capabilities 1, chemex 13, cpmg-analysis 11, dashboard-and-runs 3, exchange_fitting 11, experiments 2, filesystem 4, inspection 2, other 2, peak-fitting 12, processing 21, projects 13, spectral-density 5, structure 21, users 2.

## admin

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/admin/audit/paths` | List Path Audit Events | 🔒 |
| `GET` | `/api/admin/grants` | List Path Grants | 🔒 |
| `POST` | `/api/admin/grants` | Create Path Grant | 🔒 |
| `DELETE` | `/api/admin/grants/{grant_uuid}` | Revoke Path Grant | 🔒 |
| `PATCH` | `/api/admin/grants/{grant_uuid}` | Update Path Grant | 🔒 |
| `GET` | `/api/admin/groups` | List Path Groups | 🔒 |
| `POST` | `/api/admin/groups` | Create Path Group | 🔒 |
| `DELETE` | `/api/admin/groups/{group_id}` | Delete Path Group | 🔒 |
| `DELETE` | `/api/admin/groups/{group_id}/members/{user_id}` | Remove Group Member | 🔒 |
| `POST` | `/api/admin/groups/{group_id}/members/{user_id}` | Add Group Member | 🔒 |
| `GET` | `/api/admin/users` | Read Users | 🔒 |
| `DELETE` | `/api/admin/users/{user_id}` | Delete User | 🔒 |
| `GET` | `/api/admin/users/{user_id}/effective-roots` | Get User Effective Roots | 🔒 |
| `PUT` | `/api/admin/users/{user_id}/password` | Change User Password | 🔒 |
| `PATCH` | `/api/admin/users/{user_id}/principal` | Update User Principal | 🔒 |
| `PUT` | `/api/admin/users/{user_id}/status` | Update User Status | 🔒 |

## analysis

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/projects/{project_uuid}/analysis` | List Analyses | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis` | Create Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/compatible-sources` | List Compatible Sources For Project | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/report/palettes` | Get Report Palettes |  |
| `GET` | `/api/projects/{project_uuid}/analysis/source-parameters/{source_uuid}` | Get Cest Source Parameters | 🔒 |
| `DELETE` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}` | Delete Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}` | Get Analysis Info | 🔒 |
| `PUT` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}` | Update Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/compatible-sources` | Get Compatible Cest Sources | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/config` | Get Cest Config | 🔒 |
| `PUT` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/config` | Save Cest Config | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/generate` | Generate Cest Files | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/logs` | Get Cest Logs | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/method-parameters` | Get Cest Method Parameters | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/profiles` | Get Cest Profiles | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/report` | Export Cest Report | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/restore` | Restore Cest Analysis | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/run` | Run Cest Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/source-parameters/{source_uuid}` | Get Cest Source Parameters | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cest/stop` | Stop Cest Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex-results` | Get Typed Chemex Results | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/continue` | Continue From Run | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/report` | Export Cpmg Report | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/export` | Export Analysis Zip | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/export-token` | Create Export Token | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/export/plots` | Export Plots Direct | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/export/plots/async` | Trigger Plots Export Async | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/export/plots/download` | Download Plots Export | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/export/plots/status/{task_id}` | Check Plots Export Status | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/logs` | Get Analysis Logs | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/report` | Export Cpmg Report | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/report.html` | Get Report Html | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/report.json` | Get Report Json | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/report.pdf` | Get Report Pdf | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/report/async` | Trigger Report Pdf Async | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/report/download` | Download Report Pdf | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/report/status/{task_id}` | Check Report Pdf Status | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/restart-config` | Get Restart Config | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/restore` | Restore Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/results` | Get Analysis Results | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/results/residues/{residue}` | Get Analysis Residue Details | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/results/summary` | Get Analysis Results Summary | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/run` | Run Analysis | 🔒 |
| `PUT` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/spectra` | Update Analysis Spectra | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/statistics/download/replicates` | Download Replicates | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/statistics/histogram` | Get Parameter Histogram | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/statistics/joint-distribution` | Get Joint Distribution | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/statistics/plots/{method_name}` | Download Statistics Plots | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/statistics/summary` | Get Statistics Summary | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/steps/{step_name}/grid` | Get Step Grid Info | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/steps/{step_name}/grid/1d` | Get Grid 1D Profiles | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/steps/{step_name}/grid/2d` | Get Grid 2D Surface | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/steps/{step_name}/grid/plots/{filename}` | Get Grid Plot Pdf | 🔒 |

## analysis-report

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/analysis/report/palettes` | Get Standalone Report Palettes |  |
| `GET` | `/analysis/{analysis_uuid}/export/plots` | Download Standalone Plots Export | 🔒 |
| `POST` | `/analysis/{analysis_uuid}/export/plots/async` | Trigger Standalone Plots Export Async | 🔒 |
| `GET` | `/analysis/{analysis_uuid}/export/plots/download` | Download Standalone Plots Export | 🔒 |
| `GET` | `/analysis/{analysis_uuid}/export/plots/status/{task_id}` | Check Standalone Plots Export Status | 🔒 |
| `GET` | `/analysis/{analysis_uuid}/report.html` | Get Standalone Report Html | 🔒 |
| `GET` | `/analysis/{analysis_uuid}/report.json` | Get Standalone Report Json | 🔒 |
| `GET` | `/analysis/{analysis_uuid}/report.pdf` | Get Standalone Report Pdf | 🔒 |
| `POST` | `/analysis/{analysis_uuid}/report/async` | Trigger Standalone Report Async | 🔒 |
| `GET` | `/analysis/{analysis_uuid}/report/download` | Download Standalone Report | 🔒 |
| `GET` | `/analysis/{analysis_uuid}/report/status/{task_id}` | Check Standalone Report Status | 🔒 |
| `GET` | `/api/analysis/report/palettes` | Get Standalone Report Palettes |  |
| `GET` | `/api/analysis/{analysis_uuid}/export/plots` | Download Standalone Plots Export | 🔒 |
| `POST` | `/api/analysis/{analysis_uuid}/export/plots/async` | Trigger Standalone Plots Export Async | 🔒 |
| `GET` | `/api/analysis/{analysis_uuid}/export/plots/download` | Download Standalone Plots Export | 🔒 |
| `GET` | `/api/analysis/{analysis_uuid}/export/plots/status/{task_id}` | Check Standalone Plots Export Status | 🔒 |
| `GET` | `/api/analysis/{analysis_uuid}/report.html` | Get Standalone Report Html | 🔒 |
| `GET` | `/api/analysis/{analysis_uuid}/report.json` | Get Standalone Report Json | 🔒 |
| `GET` | `/api/analysis/{analysis_uuid}/report.pdf` | Get Standalone Report Pdf | 🔒 |
| `POST` | `/api/analysis/{analysis_uuid}/report/async` | Trigger Standalone Report Async | 🔒 |
| `GET` | `/api/analysis/{analysis_uuid}/report/download` | Download Standalone Report | 🔒 |
| `GET` | `/api/analysis/{analysis_uuid}/report/status/{task_id}` | Check Standalone Report Status | 🔒 |

## auth

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `POST` | `/api/auth/change-password` | Change Own Password | 🔒 |
| `POST` | `/api/auth/login` | Login |  |
| `POST` | `/api/auth/logout` | Logout | 🔒 |
| `POST` | `/api/auth/register` | Register |  |
| `POST` | `/auth/change-password` | Change Own Password | 🔒 |
| `POST` | `/auth/login` | Login |  |
| `POST` | `/auth/logout` | Logout | 🔒 |
| `POST` | `/auth/register` | Register |  |

## capabilities

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/capabilities` | Get Capabilities |  |

## chemex

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/chemex/models` | Get Chemex Models | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/last-run-method` | Get Last Run Method | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/last-run-parameters` | Get Last Run Parameters | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/parameters/inspect` | Inspect Chemex Parameters | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/run-overview` | Get Run Overview | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/step-timings` | Get Step Timings | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/steps/{step_name}/grid-surface` | Get Grid Surface | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/test-run` | Start Test Run | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/test-run/latest` | Get Latest Test Run | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/test-run/{test_id}` | Get Test Run | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/chemex/validate` | Validate Chemex Inputs | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/methods/validate` | Validate Method Endpoint | 🔒 |
| `GET` | `/api/projects/{project_uuid}/chemex/method-history` | Get Method History | 🔒 |

## cpmg-analysis

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cancel` | Stop Cpmg Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/config` | Get Cpmg Config | 🔒 |
| `PUT` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/config` | Save Cpmg Config | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/diagnostics` | Get Cpmg Diagnostics | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/generate` | Generate Cpmg Files | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/logs` | Get Cpmg Logs | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/method-parameters` | Get Cpmg Method Parameters | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/profiles` | Get Cpmg Profiles | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/restore` | Restore Cpmg Analysis | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/run` | Run Cpmg Analysis | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/cpmg/stop` | Stop Cpmg Analysis | 🔒 |

## dashboard-and-runs

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/users/me/dashboard` | Get Dashboard | 🔒 |
| `GET` | `/api/users/me/runs/active` | Get Active Runs | 🔒 |
| `POST` | `/api/users/me/runs/{run_uuid}/cancel` | Cancel User Run | 🔒 |

## exchange_fitting

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/cancel` | Stop Exchange Analysis | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/config` | Get Exchange Config | 🔒 |
| `PUT` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/config` | Update Exchange Config | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/generate` | Generate Exchange Files | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/logs` | Get Exchange Logs | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/method-parameters` | Get Exchange Method Parameters | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/preflight` | Run Exchange Preflight | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/profiles` | Get Exchange Profiles | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/restore` | Restore Exchange Backup | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/run` | Run Exchange Analysis | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/exchange/stop` | Stop Exchange Analysis | 🔒 |

## experiments

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/experiments/registry` | Get Registry |  |
| `GET` | `/api/experiments/registry/{module_name}` | Get Module |  |

## filesystem

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/fs/browse` | Browse Filesystem | 🔒 |
| `POST` | `/api/fs/mkdir` | Create Directory | 🔒 |
| `GET` | `/api/fs/read` | Read File Content | 🔒 |
| `POST` | `/api/fs/validate-path` | Validate Path | 🔒 |

## inspection

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/inspection/cest/one-state` | Cest One State Fits | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/inspection/cpmg/screening` | Cpmg Screening | 🔒 |

## other

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/` | Read Root |  |
| `GET` | `/api/health` | Health Check |  |

## peak-fitting

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `POST` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/export-pdf` | Export Pdf Report | 🔒 |
| `POST` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/fit-cluster` | Fit Cluster | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/jobs/{job_id}` | Get Job Status | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/jobs/{job_id}/logs` | Get Job Logs | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/latest-job` | Get Latest Job | 🔒 |
| `POST` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/preview-clusters` | Cluster Preview | 🔒 |
| `POST` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/recluster` | Recluster | 🔒 |
| `POST` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/restore` | Restore Fitting | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/results` | Get Fitting Results | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/results/clusters/{cluster_id}/planes/{plane}` | Get Cluster Surface | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/results/planes` | Get Fitted Planes | 🔒 |
| `POST` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/fitting/run` | Run Fitting | 🔒 |

## processing

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/projects/{project_uuid}/processing` | List Processing Runs | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing` | Create Processing Run | 🔒 |
| `DELETE` | `/api/projects/{project_uuid}/processing/{run_uuid}` | Delete Processing Run | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}` | Get Run | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/cancel` | Cancel Processing Run | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/conversion-defaults` | Get Conversion Defaults | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/convert` | Convert Raw Data | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/find-phases` | Find Spectrum Phases | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}/log` | Get Processing Log | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/process` | Process Converted Data | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}/processing-defaults` | Get Processing Defaults | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/register` | Register Processed Spectrum | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}/related-experiments` | Get Related Experiments | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/replace-spectrum` | Replace Project Spectrum | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}/scripts` | Get Processing Scripts | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}/viewer/api/v1/health` | Get Viewer Health | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/viewer/api/v1/spectra/open` | Open Processed Spectrum | 🔒 |
| `DELETE` | `/api/projects/{project_uuid}/processing/{run_uuid}/viewer/api/v1/spectra/{spectrum_id}` | Close Processed Spectrum | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}/viewer/api/v1/spectra/{spectrum_id}` | Get Processed Spectrum | 🔒 |
| `POST` | `/api/projects/{project_uuid}/processing/{run_uuid}/viewer/api/v1/spectra/{spectrum_id}/projection` | Project Processed Spectrum | 🔒 |
| `GET` | `/api/projects/{project_uuid}/processing/{run_uuid}/viewer/api/v1/spectra/{spectrum_id}/{part}` | Read Processed Spectrum | 🔒 |

## projects

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/projects` | List Projects | 🔒 |
| `POST` | `/api/projects` | Create Project | 🔒 |
| `POST` | `/api/projects/import` | Import Project | 🔒 |
| `DELETE` | `/api/projects/{project_uuid}` | Delete Project | 🔒 |
| `GET` | `/api/projects/{project_uuid}` | Get Project Details | 🔒 |
| `PUT` | `/api/projects/{project_uuid}` | Update Project | 🔒 |
| `GET` | `/api/projects/{project_uuid}/settings` | Get Project Settings | 🔒 |
| `PATCH` | `/api/projects/{project_uuid}/settings` | Update Project Settings | 🔒 |
| `POST` | `/api/projects/{project_uuid}/spectra` | Add Spectrum To Project | 🔒 |
| `DELETE` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}` | Remove Spectrum From Project | 🔒 |
| `PUT` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}` | Update Spectrum In Project | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/data` | Get Spectrum Data | 🔒 |
| `GET` | `/api/projects/{project_uuid}/spectra/{spectrum_uuid}/relaxation-times` | Get Spectrum Relaxation Times | 🔒 |

## spectral-density

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/sdm/export.csv` | Export Spectral Density Csv | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/sdm/report` | Generate Spectral Density Report | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/sdm/report` | Generate Spectral Density Report | 🔒 |
| `GET` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/sdm/results` | Get Spectral Density | 🔒 |
| `POST` | `/api/projects/{project_uuid}/analysis/{analysis_uuid}/sdm/run` | Run Spectral Density | 🔒 |

## structure

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `POST` | `/api/projects/{project_uuid}/structure/auto-offset` | Auto Detect Offset | 🔒 |
| `POST` | `/api/projects/{project_uuid}/structure/export/bfactor` | Export Bfactor Structure Post | 🔒 |
| `POST` | `/api/projects/{project_uuid}/structure/export/bundle` | Export Bundle Post | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/export/chimerax` | Export Chimerax Script | 🔒 |
| `POST` | `/api/projects/{project_uuid}/structure/export/chimerax` | Export Chimerax Script Post | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/export/csv` | Export Mapping Csv | 🔒 |
| `POST` | `/api/projects/{project_uuid}/structure/export/csv` | Export Mapping Csv Post | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/export/png` | Export Png Snapshot | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/export/pymol` | Export Pymol Script | 🔒 |
| `POST` | `/api/projects/{project_uuid}/structure/export/pymol` | Export Pymol Script Post | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/files` | List Structure Files | 🔒 |
| `POST` | `/api/projects/{project_uuid}/structure/files` | Upload Structure File | 🔒 |
| `POST` | `/api/projects/{project_uuid}/structure/files/fetch` | Fetch Structure File | 🔒 |
| `DELETE` | `/api/projects/{project_uuid}/structure/files/{filename}` | Delete Structure File | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/files/{filename}` | Download Structure File | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/files/{filename}/chains` | Get Structure Chains | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/mapping` | Get Residue Mapping | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/metrics` | Get Available Metrics | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/settings` | Get Viewer Settings | 🔒 |
| `PATCH` | `/api/projects/{project_uuid}/structure/settings` | Update Viewer Settings | 🔒 |
| `GET` | `/api/projects/{project_uuid}/structure/sources` | List Structure Sources | 🔒 |

## users

| Method | Path | Summary | |
| --- | --- | --- | --- |
| `GET` | `/api/users/me/preferences` | Get User Preferences | 🔒 |
| `PATCH` | `/api/users/me/preferences` | Update User Preferences | 🔒 |
