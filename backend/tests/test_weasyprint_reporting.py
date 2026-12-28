# backend/tests/test_weasyprint_reporting.py
"""
Structural and template tests for WeasyPrint reporting pipeline per Phase C.
Validates:
1. Structural PDF assertions (outlines, text extraction, no rendering errors).
2. Cross-reference pagination (resolves to real page numbers, not p. 0).
3. Repeating index table headers across multi-page index tables (50+ residues).
4. StrictUndefined template smoke tests with None/empty edge cases.
"""

from __future__ import annotations

import dataclasses
import io
import shutil
from pathlib import Path
import jinja2
import numpy as np
import pypdf
import pytest
import weasyprint

from app.services.reporting.formatting import format_with_error
from app.services.reporting.model import (
    ReportModel,
    ResidueRecord,
    build_report_model,
)
from app.services.reporting.provenance import (
    DegreeOfFreedomAccounting,
    ReportProvenance,
)
from app.services.reporting.render import (
    build_index_data,
    build_provenance_data,
    build_statistics_data,
    build_summary_data,
    create_jinja_env,
    render_weasy_pdf,
    render_html,
    render_pdf,
    stitch_pdf_report,
)
from app.services.reporting.report_generator import generate_modern_pdf_report
from app.services.reporting.uncertainty import (
    ParameterStatus,
    ResolvedParameter,
    UncertaintySource,
)


def test_html_format_with_error():
    """Verify format_with_error produces expected HTML spans and sub/superscripts."""
    param = ResolvedParameter(
        name="kex_ab",
        scope="global",
        status=ParameterStatus.FITTED,
        value=500.0,
        err_low=25.0,
        err_high=25.0,
        source=UncertaintySource.RESAMPLED,
        unit="s⁻¹",
    )
    html = format_with_error(param, style="html")
    assert '<span class="v">500</span>' in html
    assert '<span class="pm">&plusmn;25</span>' in html
    assert '<sup>ᵐ</sup>' in html
    assert 's⁻¹' in html

    # Asymmetric error
    param_asym = ResolvedParameter(
        name="pb",
        scope="global",
        status=ParameterStatus.FITTED,
        value=5.0,
        err_low=0.4,
        err_high=0.8,
        source=UncertaintySource.GRID,
        unit="%",
    )
    html_asym = format_with_error(param_asym, style="html")
    assert '<span class="v">5.0</span>' in html_asym
    assert '<sup>+0.8</sup>' in html_asym
    assert '<sub>&minus;0.4</sub>' in html_asym
    assert '<sup>ᵍ</sup>' in html_asym


def test_structural_pdf_assertions_single_step():
    """Assert PDF outline, residue anchors in extracted text, and no error messages."""
    fixture_dir = Path(__file__).parent / "fixtures" / "chemex_trees" / "single_step"
    pdf_buf = generate_modern_pdf_report(fixture_dir, "Single Step Verification")

    reader = pypdf.PdfReader(pdf_buf)
    assert len(reader.pages) >= 3

    # 1. Structural outline check (supports hierarchical WeasyPrint bookmark levels)
    assert reader.outline is not None
    def count_outline_nodes(nodes):
        count = 0
        for node in nodes:
            if isinstance(node, list):
                count += count_outline_nodes(node)
            else:
                count += 1
        return count

    total_outline_items = count_outline_nodes(reader.outline)
    assert total_outline_items >= 8

    # 2. Extract full text from all pages
    all_text = ""
    for page in reader.pages:
        all_text += page.extract_text() + "\n"

    # 3. Assert no error strings
    assert "Error rendering page" not in all_text

    # 4. Check for anchor text in extracted pages
    model = build_report_model(fixture_dir, "Single Step Verification")
    for r in model.residues:
        assert r.anchor in all_text


def test_multi_page_index_header_repeats_and_cross_ref():
    """
    Render synthetic 60-residue model (50+ residues requirement).
    Assert that the index table header repeats on every page it spans,
    and cross-references resolve to real page numbers (not p. 0 or p. ).
    """
    residues = []
    for i in range(1, 61):
        res_name = f"{i}N"
        r_rec = ResidueRecord(
            raw_key=res_name,
            display_name=res_name,
            chi2_red=1.05,
            dw=ResolvedParameter(f"dw_{res_name}", res_name, 2.5, 0.1, 0.1, source=UncertaintySource.COVARIANCE),
            r1a=ResolvedParameter(f"r1a_{res_name}", res_name, 1.8, 0.05, 0.05, source=UncertaintySource.COVARIANCE),
            r2a=ResolvedParameter(f"r2a_{res_name}", res_name, 8.5, 0.3, 0.3, source=UncertaintySource.COVARIANCE),
            r2b=ResolvedParameter(f"r2b_{res_name}", res_name, 8.5, 0.3, 0.3, source=UncertaintySource.COVARIANCE),
            csa=ResolvedParameter(f"csa_{res_name}", res_name, 118.0),
            csb=ResolvedParameter(f"csb_{res_name}", res_name, 120.5),
            flags=["χ²ᵣ=2.50"] if i % 10 == 0 else [],
            experiments=[],
        )
        residues.append(r_rec)

    dof = DegreeOfFreedomAccounting(
        n_data_global=1200,
        n_global_params=2,
        n_local_params_total=240,
        n_varys_global=242,
        dof_global=958,
        chi2_global=1005.0,
        chi2_red_global=1.05,
    )
    prov = ReportProvenance(
        timestamp_iso="2026-09-04T12:00:00Z",
        resoflow_version="2026.2.0",
        git_sha="test",
        chemex_version="2026.6.1",
        chemex_image_digest="sha256:abc",
        analysis_name="Synthetic 60-Residue Analysis",
        analysis_uuid="test-uuid",
        analysis_type="CEST",
        model_name="2ST",
        minimizer="leastsq",
        convergence_status="CONVERGED",
        b0_fields=["800 MHz"],
        temperature_k=298.15,
        carrier_ppm=119.0,
        b1_fields=[],
        input_files=[],
        dof_accounting=dof,
        delta_omega_convention="omega_B - omega_A",
        uncertainty_sources_used=["COVARIANCE"],
        has_statistics_runs=False,
    )

    model = ReportModel(
        analysis_name="Synthetic 60-Residue Analysis",
        analysis_type="CEST",
        analysis_dir=Path("/tmp"),
        results={},
        provenance=prov,
        derived_kinetics={},
        residues=residues,
        global_params=[
            ("kex_ab", ResolvedParameter("kex_ab", "global", 500.0, 25.0, 25.0, source=UncertaintySource.COVARIANCE, unit="s⁻¹")),
            ("pb", ResolvedParameter("pb", "global", 5.0, 0.2, 0.2, source=UncertaintySource.COVARIANCE, unit="%")),
        ],
        resampled={},
        grid_1d={},
        ledger={"COVARIANCE": 242},
    )

    summary_data = build_summary_data(model)
    index_data = build_index_data(model, front_pages=3)
    ctx_front = {
        "model": model,
        "summary_data": summary_data,
        "index_data": index_data,
        "style": "publication",
    }
    pdf_bytes = render_weasy_pdf("front.html", ctx_front)
    reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))

    # Should span multiple pages (1 summary + 2 index pages = 3 pages)
    assert len(reader.pages) >= 3

    # Check page 2 and page 3 both have the repeated index table header
    page2_text = reader.pages[1].extract_text()
    page3_text = reader.pages[2].extract_text()
    assert "Residue Results Index" in page2_text or "Residue Red. χ²" in page2_text
    assert "Residue Red. χ²" in page3_text

    # Verify cross-reference pagination resolves to real page numbers (not 'p. 0' or 'p. ')
    for p in reader.pages[1:]:
        t = p.extract_text()
        assert "p. 0" not in t
        assert "p. \n" not in t
        # Cross reference exists
        assert "p. " in t


@pytest.mark.parametrize("kind", ["profile", "distribution", "grid-1d"])
def test_a_grid_of_plots_starts_below_its_heading(kind):
    """WeasyPrint moved flex containers on to the next page: one page was blank, one held the heading only."""
    from app.services.reporting.render import STATIC_DIR

    svg = '<svg viewBox="0 0 100 70"><rect width="100" height="70"/></svg>'
    cards = "".join(f'<div class="{kind}-card"><span>plot-{i}.</span>{svg}</div>' for i in range(9))
    document = f"""<style>{(STATIC_DIR / "print.css").read_text()}</style>
        <p>before</p><div class="page-break"></div><h2>Heading</h2><div class="{kind}-grid">{cards}</div>"""
    pages = [p.extract_text() for p in pypdf.PdfReader(io.BytesIO(weasyprint.HTML(string=document).write_pdf())).pages]

    assert len(pages) == 3
    assert "Heading" in pages[1]
    assert [page.count("plot-") for page in pages] == [0, 6, 3]


def test_step_table_names_the_fitted_globals():
    """A global stopped by a bound was fitted too; only fixed ones may be left out."""
    from types import SimpleNamespace

    from app.services.reporting.uncertainty import ParameterStatus

    def step(name, kex_status, pb_status):
        return SimpleNamespace(
            step_index=1, step_name=name, status="complete", residues=[], has_grid=False, has_statistics=False,
            dof_info=None,
            global_params=[
                ("kex_ab", ResolvedParameter("kex_ab", "global", 340.0, status=kex_status)),
                ("pb", ResolvedParameter("pb", "global", 0.36, status=pb_status)),
            ],
        )

    model = SimpleNamespace(
        analysis_type="CEST", global_params=[], derived_kinetics={}, is_multi_step=True,
        provenance=SimpleNamespace(dof_accounting=SimpleNamespace(chi2_global=1.0, dof_global=1, chi2_red_global=1.0)),
        steps=[
            step("STEP1", ParameterStatus.FITTED, ParameterStatus.AT_BOUND),
            step("STEP2", ParameterStatus.FIXED, ParameterStatus.FIXED),
        ],
    )
    rows = build_summary_data(model)["multi_step_pipeline"]
    assert rows[0]["fitted_globals"] == "k<sub>ex</sub>, p<sub>b</sub>"
    assert rows[1]["fitted_globals"] == "None (Fixed)"


def test_template_smoke_strict_undefined():
    """
    Template smoke test: Verify that undefined context keys fail loudly with StrictUndefined
    rather than rendering empty blanks.
    """
    env = create_jinja_env()
    tpl = env.from_string("<div>{{ missing_var.foo }}</div>")
    with pytest.raises(jinja2.UndefinedError):
        tpl.render()


def test_smoke_zero_residues_and_empty_caches():
    """
    Test rendering when model has 0 residues, empty grid cache, and no statistics runs.
    Ensures templates render cleanly without crash or blank error artifacts.
    """
    dof = DegreeOfFreedomAccounting(
        n_data_global=0,
        n_global_params=0,
        n_local_params_total=0,
        n_varys_global=0,
        dof_global=0,
        chi2_global=0.0,
        chi2_red_global=0.0,
    )
    prov = ReportProvenance(
        timestamp_iso="2026-09-04T12:00:00Z",
        resoflow_version="2026.2.0",
        git_sha="test",
        chemex_version="2026.6.1",
        chemex_image_digest="sha256:abc",
        analysis_name="Empty Model Test",
        analysis_uuid="empty-uuid",
        analysis_type="CEST",
        model_name="2ST",
        minimizer="leastsq",
        convergence_status="CONVERGED",
        b0_fields=[],
        temperature_k=None,
        carrier_ppm=None,
        b1_fields=[],
        input_files=[],
        dof_accounting=dof,
        delta_omega_convention="omega_B - omega_A",
        uncertainty_sources_used=["COVARIANCE"],
        has_statistics_runs=False,
    )

    model = ReportModel(
        analysis_name="Empty Model Test",
        analysis_type="CEST",
        analysis_dir=Path("/tmp"),
        results={},
        provenance=prov,
        derived_kinetics={},
        residues=[],
        global_params=[],
        resampled={},
        grid_1d={},
        ledger={},
    )

    summary_data = build_summary_data(model)
    index_data = build_index_data(model, front_pages=2)
    prov_data = build_provenance_data(model)

    pdf_front = render_weasy_pdf("front.html", {
        "model": model,
        "summary_data": summary_data,
        "index_data": index_data,
        "style": "publication",
    })
    pdf_back = render_weasy_pdf("back.html", {
        "model": model,
        "prov": model.provenance,
        "prov_data": prov_data,
        "style": "publication",
    })

    assert len(pypdf.PdfReader(io.BytesIO(pdf_front)).pages) >= 1
    assert len(pypdf.PdfReader(io.BytesIO(pdf_back)).pages) >= 1


def test_render_html_and_pdf_size_check():
    """
    Verify render_html produces valid HTML and render_pdf generates a clean,
    compact PDF within size budget (e.g. ~100-200 KB for single_step) using
    300 dpi base64 PNG for dense heatmaps and SVG for vector profiles.
    """
    # ChemEx 2026.9 records the correlations that the heatmap shows
    fixture_dir = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "single_step"
    model = build_report_model(fixture_dir, "single_step", "CPMG")

    # 1. HTML rendering check
    html_str = render_html(model, style="screen")
    assert "<!DOCTYPE html>" in html_str
    assert "single_step" in html_str
    assert "<svg" in html_str
    assert "data:image/png;base64," in html_str

    # 2. PDF rendering check
    pdf_buf = render_pdf(model, style="publication")
    pdf_bytes = pdf_buf.getvalue()
    size_kb = len(pdf_bytes) / 1024

    # Assert PDF validity
    reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
    assert len(reader.pages) >= 5

    # Size check: 7 pages with 8 embedded figures was reference ~91 KB;
    # Ensure it is well within reasonable bounds. The heatmap, with R2 at both fields, is most of it.
    assert size_kb < 400, f"PDF file size too large: {size_kb:.1f} KB (dense artist might be emitting raw SVG)"


def test_retire_matplotlib_assembler():
    """
    Verify that report_generator.py has retired matplotlib page assembly,
    PdfPages, _draw_header_footer, and ax.table, acting as a thin coordinator shim.
    """
    import inspect
    from app.services.reporting import report_generator

    source = inspect.getsource(report_generator)
    assert "PdfPages" not in source
    assert "_draw_header_footer" not in source
    assert "ax.table" not in source
    assert "page_generators" not in source
    assert "GridSpec" not in source


class TestPhaseEReportEndpoints:
    @pytest.fixture(autouse=True)
    def setup_app(self, monkeypatch):
        import tempfile
        import shutil
        from fastapi.testclient import TestClient
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker
        from sqlalchemy.pool import StaticPool
        from app import models, database, security
        from app.main import app
        from app.services.reporting.tasks import generate_report_pdf_task

        engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
        models.Base.metadata.create_all(bind=engine)

        def override_get_db():
            db = TestingSessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[database.get_db] = override_get_db

        self.db = TestingSessionLocal()
        self.tmpdir = tempfile.TemporaryDirectory()
        self.project_dir = Path(self.tmpdir.name)

        user = models.User(
            email="report_user@test.com",
            hashed_password=security.get_password_hash("password123"),
            full_name="Report Tester",
            is_active=True,
        )
        self.db.add(user)
        self.db.commit()
        self.db.refresh(user)
        self.user = user

        token = security.create_access_token(data={"sub": user.email})
        self.headers = {"Authorization": f"Bearer {token}"}

        project = models.Project(
            project_uuid="proj-phase-e",
            name="Phase E Project",
            user_id=user.id,
            local_directory_path=str(self.project_dir),
        )
        self.db.add(project)
        self.db.commit()
        self.db.refresh(project)
        self.project = project

        analysis = models.Analysis(
            analysis_uuid="analysis-phase-e",
            name="Phase E Analysis",
            analysis_type="CPMG",
            project_id=project.id,
            status="COMPLETED",
        )
        self.db.add(analysis)
        self.db.commit()
        self.db.refresh(analysis)
        self.analysis = analysis

        # Copy single_step fixture to run_dir
        fixture_src = Path(__file__).parent / "fixtures" / "chemex_trees" / "single_step"
        self.run_dir = self.project_dir / "cpmg_fitting" / analysis.analysis_uuid
        shutil.copytree(fixture_src, self.run_dir)

        analysis.results_path = str(self.run_dir / "results.json")
        self.db.commit()

        self.client = TestClient(app)

        yield

        app.dependency_overrides.clear()
        self.tmpdir.cleanup()
        self.db.close()

    def test_report_html_endpoints(self):
        """Verify report.html returns 200, styled with screen.css and sticky headers."""
        # 1. Nested endpoint
        res = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{self.analysis.analysis_uuid}/report.html?style=screen",
            headers=self.headers,
        )
        assert res.status_code == 200
        assert "text/html" in res.headers["content-type"]
        assert "Phase E Analysis" in res.text
        assert "position: sticky" in res.text
        assert "scroll-margin-top" in res.text
        assert "id=\"res-" in res.text

        # 2. Standalone endpoint per spec §9
        res_standalone = self.client.get(
            f"/analysis/{self.analysis.analysis_uuid}/report.html",
            headers=self.headers,
        )
        assert res_standalone.status_code == 200
        assert "text/html" in res_standalone.headers["content-type"]

    def test_report_json_endpoints(self):
        """Verify report.json returns 200, returning serialized ReportModel."""
        # 1. Nested endpoint
        res = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{self.analysis.analysis_uuid}/report.json",
            headers=self.headers,
        )
        assert res.status_code == 200
        assert "application/json" in res.headers["content-type"]
        data = res.json()
        assert data["analysis_name"] == "Phase E Analysis"
        assert len(data["residues"]) > 0
        assert "global_params" in data
        assert "derived_kinetics" in data

        # 2. Standalone endpoint per spec §9
        res_standalone = self.client.get(
            f"/analysis/{self.analysis.analysis_uuid}/report.json",
            headers=self.headers,
        )
        assert res_standalone.status_code == 200
        assert res_standalone.json()["analysis_name"] == "Phase E Analysis"

    def test_report_pdf_endpoint(self):
        """Verify report.pdf returns publication PDF."""
        res = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{self.analysis.analysis_uuid}/report.pdf",
            headers=self.headers,
        )
        assert res.status_code == 200
        assert res.headers["content-type"] == "application/pdf"
        reader = pypdf.PdfReader(io.BytesIO(res.content))
        assert len(reader.pages) >= 5

    def test_async_task_and_token_download_flow(self):
        """Verify Celery task dispatch and signed expiring token delivery."""
        from app.services.reporting.tasks import generate_report_pdf_task

        # 1. Trigger async report generation
        res = self.client.post(
            f"/api/projects/{self.project.project_uuid}/analysis/{self.analysis.analysis_uuid}/report/async",
            json={"style": "publication"},
            headers=self.headers,
        )
        assert res.status_code == 200
        data = res.json()
        assert "task_id" in data
        assert "token" in data
        assert "download_url" in data

        # 2. Check task status endpoint
        status_res = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{self.analysis.analysis_uuid}/report/status/{data['task_id']}",
            headers=self.headers,
        )
        assert status_res.status_code == 200
        assert "ready" in status_res.json()

        # 3. Run the Celery task directly to produce report.pdf
        task_res = generate_report_pdf_task(self.analysis.analysis_uuid, style="publication", db=self.db)
        assert task_res["status"] == "COMPLETED"
        assert (self.run_dir / "report.pdf").exists()

        # 4. Download report using signed token
        dl_res = self.client.get(data["download_url"])
        assert dl_res.status_code == 200
        assert dl_res.headers["content-type"] == "application/pdf"
        assert len(dl_res.content) > 1000

        # 5. Verify single-use token replay fails
        dl_replay = self.client.get(data["download_url"])
        assert dl_replay.status_code == 401

    def test_report_auth_and_scoping(self):
        """Verify authentication requirements and cross-user scoping."""
        from app import models, security

        # Unauthenticated request
        res_no_auth = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{self.analysis.analysis_uuid}/report.html"
        )
        assert res_no_auth.status_code == 401

        # Other user's token
        other_user = models.User(
            email="intruder@test.com",
            hashed_password=security.get_password_hash("password123"),
            full_name="Intruder",
            is_active=True,
        )
        self.db.add(other_user)
        self.db.commit()
        other_token = security.create_access_token(data={"sub": other_user.email})
        other_headers = {"Authorization": f"Bearer {other_token}"}

        res_forbidden = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{self.analysis.analysis_uuid}/report.html",
            headers=other_headers,
        )
        assert res_forbidden.status_code in (403, 404)

    def test_report_endpoints_reject_non_dispersion_analysis(self):
        """Verify report endpoints return 400 for unsupported analysis types."""
        from app import models

        unsupported_analysis = models.Analysis(
            analysis_uuid="analysis-unsupported-test",
            name="Unsupported Test Analysis",
            analysis_type="UNKNOWN",
            project_id=self.project.id,
            status="COMPLETED",
        )
        self.db.add(unsupported_analysis)
        self.db.commit()
        self.db.refresh(unsupported_analysis)

        # 1. report.html returns 400 Bad Request
        res_html = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{unsupported_analysis.analysis_uuid}/report.html",
            headers=self.headers,
        )
        assert res_html.status_code == 400
        assert "Interactive reports are available for CPMG, CEST, R1, R2, hetNOE and SDM analyses" in res_html.json()["detail"]

        # 2. Standalone report.html returns 400
        res_standalone_html = self.client.get(
            f"/analysis/{unsupported_analysis.analysis_uuid}/report.html",
            headers=self.headers,
        )
        assert res_standalone_html.status_code == 400

        # 3. report.json returns 400
        res_json = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{unsupported_analysis.analysis_uuid}/report.json",
            headers=self.headers,
        )
        assert res_json.status_code == 400

        # 4. report.pdf returns 400
        res_pdf = self.client.get(
            f"/api/projects/{self.project.project_uuid}/analysis/{unsupported_analysis.analysis_uuid}/report.pdf",
            headers=self.headers,
        )
        assert res_pdf.status_code == 400

        # 5. Async report trigger returns 400
        res_async = self.client.post(
            f"/api/projects/{self.project.project_uuid}/analysis/{unsupported_analysis.analysis_uuid}/report/async",
            json={"style": "publication"},
            headers=self.headers,
        )
        assert res_async.status_code == 400


def test_format_subscript_html():
    from app.services.reporting.formatting import format_subscript_html

    assert format_subscript_html("k_ex") == "k<sub>ex</sub>"
    assert format_subscript_html("p_b") == "p<sub>b</sub>"
    assert format_subscript_html("p_a") == "p<sub>a</sub>"
    assert format_subscript_html("χ²_red") == "χ²<sub>red</sub>"
    assert format_subscript_html("k_AB") == "k<sub>AB</sub>"
    assert format_subscript_html("k_BA") == "k<sub>BA</sub>"
    assert format_subscript_html("τ_B") == "τ<sub>B</sub>"
    assert format_subscript_html("τ_A") == "τ<sub>A</sub>"
    assert format_subscript_html("CS_A") == "CS<sub>A</sub>"
    assert format_subscript_html("CS_B") == "CS<sub>B</sub>"
    assert format_subscript_html("Δω_AB") == "Δω<sub>AB</sub>"
    assert format_subscript_html("R₂A") == "R<sub>2A</sub>"
    assert format_subscript_html("R₂B") == "R<sub>2B</sub>"
    assert format_subscript_html("R₁A") == "R<sub>1A</sub>"
    assert format_subscript_html("k_ex · p_b") == "k<sub>ex</sub> · p<sub>b</sub>"
    assert format_subscript_html("1 / k_BA") == "1 / k<sub>BA</sub>"
    assert format_subscript_html("Derived (1 − p_b)") == "Derived (1 − p<sub>b</sub>)"


def test_asymmetric_error_symmetric_rounding():
    """Verify that when err_low and err_high round to the exact same string, ± is used."""
    from app.services.reporting.formatting import format_with_error
    from app.services.reporting.uncertainty import ResolvedParameter, UncertaintySource, ParameterStatus

    param = ResolvedParameter(
        name="dw",
        scope="residue",
        status=ParameterStatus.FITTED,
        value=6.65,
        err_low=0.048,
        err_high=0.052,
        source=UncertaintySource.RESAMPLED,
        unit="ppm",
    )
    html = format_with_error(param, style="html")
    assert '<span class="pm">&plusmn;0.05</span>' in html
    assert '<sup>+0.05</sup>' not in html

    # With include_unit=False
    html_no_unit = format_with_error(param, style="html", include_unit=False)
    assert '<span class="pm">&plusmn;0.05</span>' in html_no_unit
    assert 'ppm' not in html_no_unit


def test_multi_step_report_rendering():
    """Verify that multi-step fits render dedicated sections with pipeline overview and step bookmarks."""
    import io
    import pypdf
    from app.services.reporting.model import build_report_model
    from app.services.reporting.render import build_report_context, render_html, render_pdf

    fix_dir = Path(__file__).parent / "fixtures" / "chemex_trees" / "multi_step"
    model = build_report_model(
        analysis_dir=fix_dir,
        analysis_name="multi_step",
        analysis_type="CPMG",
    )
    assert model.is_multi_step is True

    # 1. Context validation
    ctx = build_report_context(model)
    assert "steps_data" in ctx
    assert len(ctx["steps_data"]) == 2
    assert "multi_step_pipeline" in ctx["summary_data"]
    assert len(ctx["summary_data"]["multi_step_pipeline"]) == 2

    # 2. HTML output validation
    html = render_html(model)
    assert "Multi-Step Fit Pipeline Overview" in html
    assert "Step 1: STEP1" in html
    assert "Step 2: STEP2" in html
    assert "res-STEP1-15N" in html
    assert "res-STEP2-15N" in html
    assert "res-STEP2-31N" in html

    # 3. PDF outline bookmarks validation
    pdf_bytes = render_pdf(model).getvalue()
    assert len(pdf_bytes) > 50000
    reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
    outline_titles = [item.title for item in reader.outline if not isinstance(item, list)]
    assert any("CPMG Relaxation Dispersion Analysis Report" in t for t in outline_titles)
    assert any("Step 1: STEP1" in t for t in outline_titles)
    assert any("Step 2: STEP2" in t for t in outline_titles)
    assert any("Provenance & Acquisition Metadata" in t for t in outline_titles)


def test_plot_styles_and_custom_palette():
    """Verify palette resolution for presets, custom hex, and thread-safe context."""
    from app.services.reporting.plot_styles import (
        get_plot_palette,
        get_current_palette,
        apply_report_style,
        PALETTES,
        PALETTE_METADATA,
        OKABE_ITO,
    )

    # 1. Preset resolution
    assert get_plot_palette("okabe_ito") == OKABE_ITO
    assert get_plot_palette("emerald_green") == PALETTES["emerald_green"]
    assert get_plot_palette("EMERALD-GREEN") == PALETTES["emerald_green"]
    assert get_plot_palette(None) == OKABE_ITO

    # 2. Custom hex resolution
    custom = get_plot_palette("#10B981")
    assert custom[0] == "#10B981"
    assert len(custom) >= 7

    # 3. Context manager behavior
    with apply_report_style("publication", palette="crimson_rose"):
        active = get_current_palette()
        assert active == PALETTES["crimson_rose"]

    # Restores default after context
    assert get_current_palette() == OKABE_ITO

    # 4. Metadata sanity
    assert len(PALETTE_METADATA) == 7
    assert all("id" in p and "primary" in p and "colors" in p for p in PALETTE_METADATA)


def test_figures_with_palette_rendering():
    """Verify figure functions properly inject active palette into rendered SVGs."""
    from app.services.reporting import figures
    from app.services.reporting.plot_styles import PALETTES

    # Test parameter distribution with custom hex
    data = np.array([500.0, 510.0, 495.0, 505.0, 490.0, 520.0])
    svg_custom = figures.parameter_distribution_plot(data, "kex_ab", palette="#10B981")
    assert "#10b981" in svg_custom.lower() or "#10B981" in svg_custom

    # Test 1D grid profile with emerald green preset
    prof = {
        "parameter": "kex_ab",
        "x": [400.0, 450.0, 500.0, 550.0, 600.0],
        "delta_chisqr": [9.0, 2.5, 0.0, 2.8, 10.2],
    }
    svg_preset = figures.grid_1d_profile_plot(prof, palette="emerald_green")
    emerald_primary = PALETTES["emerald_green"][0]
    assert emerald_primary.lower() in svg_preset.lower()


def test_report_render_with_palette():
    """Verify full HTML and PDF rendering with preset and custom color palettes."""
    from app.services.reporting.model import build_report_model
    from app.services.reporting.render import render_html, render_pdf

    fix_dir = Path(__file__).parent / "fixtures" / "chemex_trees" / "single_step"
    model = build_report_model(
        analysis_dir=fix_dir,
        analysis_name="single_step",
        analysis_type="CEST",
    )

    # 1. Render HTML with preset
    html_str = render_html(model, palette="deep_violet")
    assert "data:image/svg+xml;utf8" in html_str or "<svg" in html_str

    # 2. Render PDF with custom hex
    pdf_buf = render_pdf(model, palette="#BE123C")
    assert len(pdf_buf.getvalue()) > 50000


def test_relaxation_report_generation(tmp_path):
    """Verify relaxation reporting pipeline (R1/R2/hetNOE) for HTML and PDF generation."""
    import json
    from app.services.reporting.model import build_report_model
    from app.services.reporting.render import render_html, render_pdf
    import pypdf

    peak_results = []
    for i in range(1, 11):
        peak_results.append({
            "assignment": f"{i}ALA",
            "res_num": i,
            "res_name": "ALA",
            "rate": 10.0 + i * 0.2,
            "rate_err": 0.15,
            "amplitude": 1000000.0,
            "amplitude_err": 5000.0,
            "redchi": 1.05,
            "rmse": 2500.0,
            "times": [0.01, 0.02, 0.04, 0.08],
            "intensities": [1000000.0, 800000.0, 500000.0, 250000.0],
            "intensities_err": [10000.0, 8000.0, 5000.0, 2500.0],
            "fit_times_dense": [0.01, 0.03, 0.05, 0.08],
            "fit_intensities_dense": [1000000.0, 700000.0, 450000.0, 250000.0],
            "residuals": [100.0, -150.0, 200.0, -50.0],
        })

    results_data = {
        "peak_results": peak_results,
        "noise_model": "lineshape",
        "uncertainty_method": "covariance",
    }
    (tmp_path / "results.json").write_text(json.dumps(results_data), encoding="utf-8")

    model = build_report_model(
        analysis_dir=tmp_path,
        analysis_name="Synthetic R2 Fit",
        analysis_type="R2",
    )
    assert len(model.residues) == 10
    assert model.sequence_summary is not None
    assert model.sequence_summary["n_residues"] == 10

    # 1. HTML render check
    html_str = render_html(model, style="screen")
    assert "Sequence Rate Profile" in html_str
    assert "Residue Results Index" in html_str
    assert "R₂ (s⁻¹)" in html_str
    assert "1ALA" in html_str

    # 2. PDF render check
    pdf_buf = render_pdf(model, style="publication")
    reader = pypdf.PdfReader(pdf_buf)
    assert len(reader.pages) >= 2


@pytest.mark.parametrize("name", ["multi_step", "cest_grid_edge", "killed_step2"])
def test_steps_with_covariance_statistics_render(name, tmp_path):
    """A step does not know the type of its analysis, which its statistics need."""
    run = tmp_path / name  # rendering can write beside the results
    shutil.copytree(Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / name, run)
    model = build_report_model(run, "Test", "CEST", use_cache=False)
    with_statistics = [s.step_name for s in model.steps if s.has_statistics and not s.resampled]
    assert with_statistics

    reader = pypdf.PdfReader(io.BytesIO(generate_modern_pdf_report(run, "Test").getvalue()))
    text = "\n".join(page.extract_text() for page in reader.pages)
    for step_name in with_statistics:
        assert f"Step Statistical Uncertainty Analysis ({step_name})" in text
    assert "Covariance Parameter Distributions" in text


def test_statistics_of_a_step_follow_the_analysis_type():
    """The same step lists rates for a relaxation analysis and exchange parameters otherwise."""
    fitted = dict(scope="residue", status=ParameterStatus.FITTED, source=UncertaintySource.COVARIANCE)
    rate = ResolvedParameter(name="rate", value=12.0, err_low=0.5, err_high=0.5, unit="s⁻¹", **fitted)
    dw = ResolvedParameter(name="dw_ab", value=2.0, err_low=0.1, err_high=0.1, unit="ppm", **fitted)
    run = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "multi_step"
    step = build_report_model(run, "Test", "CEST", use_cache=False).steps[0]
    step.global_params = []
    step.residues = step.residues[:1]
    residue = step.residues[0]
    residue.rate, residue.dw = rate, dw

    def names(analysis_type):
        method = build_statistics_data(step, analysis_type)["methods"][0]
        return [d["name"] for d in method["distributions"]]

    assert names("R1") == [f"R₁ ({residue.display_name})"]
    assert names("CEST")[0] == f"Δω ({residue.display_name})"


@pytest.mark.parametrize("resampled", [False, True])
def test_no_fitted_residue_is_left_out(resampled, monkeypatch):
    """Detailed fits were of flagged residues only, and longer lists were cut after 24 entries or 4 grid scans."""
    from app.services.reporting import figures, render

    for name in (
        "detailed_residue_plot", "parameter_distribution_plot", "covariance_distribution_plot",
        "correlation_matrix_plot", "grid_1d_profile_plot",
    ):
        monkeypatch.setattr(figures, name, lambda *args, **kwargs: "")

    run = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "multi_step"
    model = build_report_model(run, "Test", "CEST", use_cache=False)
    names = [f"{i}N" for i in range(1, 31)]
    fitted = dict(value=2.0, err_low=0.1, err_high=0.1, status=ParameterStatus.FITTED, source=UncertaintySource.COVARIANCE)
    model.residues = [
        dataclasses.replace(
            model.residues[0], raw_key=name, display_name=name, flags=[], rates_by_field={}, by_conditions={},
            dw=ResolvedParameter(name="dw_ab", scope=name, **fitted),
        )
        for name in names
    ]
    model.resampled = {"MCMC": {
        "parameter_names": [*(f"DW_AB, NUC->{name}" for name in names), "KEX_AB", "lnprob"],
        "replicates": np.random.default_rng(0).normal(size=(50, len(names) + 2)),
    }} if resampled else {}
    model.grid_1d = {name: {"parameter": f"DW_AB, NUC->{name}"} for name in names}
    model.provenance.dof_accounting.residue_dofs = {name: {"ndata": 10} for name in names}

    assert [r["display_name"] for r in render.build_detailed_residues(model)] == names
    assert [r["name"] for r in build_provenance_data(model)["residue_dofs"]] == names
    assert len(render.build_grid_1d_data(model)) == len(names)
    distributions = [d["name"] for d in build_statistics_data(model, "CEST")["methods"][0]["distributions"]]
    expected = [f"DW_AB, NUC->{name}" if resampled else f"Δω ({name})" for name in names]
    assert [name for name in distributions if name in expected] == expected
    if resampled:
        assert distributions == ["KEX_AB", *expected, "lnprob"]


def test_the_covariance_warning_names_the_fitted_parameters():
    """It said "COVARIANCE" instead, also when only derived values had an error from the covariance."""
    def value(name, scope, source, status=ParameterStatus.FITTED):
        return ResolvedParameter(name=name, scope=scope, value=2.0, err_low=0.1, err_high=0.1, source=source, status=status)

    resampled, covariance = UncertaintySource.RESAMPLED, UncertaintySource.COVARIANCE
    run = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9" / "multi_step"
    model = build_report_model(run, "Test", "CEST", use_cache=False)
    model.provenance.uncertainty_sources_used = ["RESAMPLED", "COVARIANCE"]
    model.global_params = [(name, value(name, "global", resampled)) for name in ("kex_ab", "pb")]
    model.residues = [
        dataclasses.replace(
            model.residues[0], raw_key=name, display_name=name, rates_by_field={}, by_conditions={},
            **{attr: value(attr, name, resampled) for attr in ("dw", "r1a", "r2a")},
            csa=value("cs_a", name, UncertaintySource.NONE, ParameterStatus.FIXED),
            **{attr: value(attr, name, covariance, ParameterStatus.DERIVED) for attr in ("r2b", "csb")},
        )
        for name in ("3N", "14N", "15N")
    ]
    warning = "Partial Resolution Warning"
    assert build_provenance_data(model)["fallback_params"] == []
    assert warning not in render_html(model)

    model.global_params[0] = ("kex_ab", value("kex_ab", "global", covariance))
    for residue in model.residues:
        residue.r1a = value("r1_a", residue.raw_key, covariance)
    for residue in model.residues[:2]:
        residue.dw = value("dw_ab", residue.raw_key, covariance)
    model.residues[2].rates_by_field = {"r2_a": [
        ("500.0MHZ", value("r2_a", "15N", resampled)), ("800.0MHZ", value("r2_a", "15N", covariance)),
    ]}
    expected = ["k_ex", "Δω: 3N, 14N", "R₁A: all residues", "R₂A, 800.0 MHz: 15N"]
    assert build_provenance_data(model)["fallback_params"] == expected
    html = render_html(model)
    assert warning in html and "; ".join(expected) in html

    model.provenance.uncertainty_sources_used = ["COVARIANCE"]  # a fit without resampling
    assert build_provenance_data(model)["fallback_params"] == []
