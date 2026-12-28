"""
Comprehensive test suite for streamed deterministic ZIP export (Phase 10).
Tests token signing, single-use consumption, archive streaming, MANIFEST verification,
and byte-identical deterministic reproducibility.
"""

import csv
import hashlib
import io
import json
import shutil
import subprocess
import time
import zipfile
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.export.zip_export import (
    generate_export_token,
    verify_export_token,
    stream_analysis_zip,
)
from app.services.reporting.model import build_report_model
from app.services.reporting.provenance import RESOFLOW_VERSION, extract_report_provenance

FIXTURES_ROOT = Path(__file__).parent / "fixtures" / "chemex_trees"
TREES_2026_9 = Path(__file__).parent / "fixtures" / "chemex_trees_2026_9"


def _archive() -> bytes:
    return b"".join(stream_analysis_zip(
        analysis_dir=FIXTURES_ROOT / "cest_step_grid",
        analysis_name="test_cest",
        analysis_type="CEST",
        include_data=True,
        include_plots=True,
        include_statistics=True,
    ))


@pytest.fixture(scope="module")
def archive_bytes() -> bytes:
    """One archive for the tests that read it: rendering its report takes most of a minute."""
    return _archive()


class TestZipExport:
    """Test suite for ZIP export generator and authentication tokens."""

    def test_export_token_lifecycle(self):
        """Test token creation, successful verification, and single-use consumption."""
        p_uuid = "proj-123"
        a_uuid = "analysis-456"
        user_id = 1
        opts = {"include_data": True, "style": "publication"}

        token = generate_export_token(p_uuid, a_uuid, user_id, options=opts, validity_seconds=60)
        assert isinstance(token, str) and "." in token

        # 1. First verification should succeed
        valid, token_opts, err = verify_export_token(token, p_uuid, a_uuid)
        assert valid is True
        assert token_opts == opts
        assert err == ""

        # 2. Replay of consumed token must fail
        valid_again, _, err_again = verify_export_token(token, p_uuid, a_uuid)
        assert valid_again is False
        assert "already used" in err_again

    def test_export_token_tampering_and_mismatch(self):
        """Test that tampered tokens or mismatched IDs are rejected."""
        p_uuid = "proj-123"
        a_uuid = "analysis-456"
        token = generate_export_token(p_uuid, a_uuid, user_id=1, validity_seconds=60)

        # Mismatched analysis UUID
        valid, _, err = verify_export_token(token, p_uuid, "wrong-analysis")
        assert valid is False

        # Tampered token
        tampered = token[:-4] + "abcd"
        valid, _, err = verify_export_token(tampered, p_uuid, a_uuid)
        assert valid is False
        assert "signature" in err.lower()

    def test_export_token_expiration(self):
        """Test that expired tokens are rejected."""
        p_uuid = "proj-123"
        a_uuid = "analysis-456"
        token = generate_export_token(p_uuid, a_uuid, user_id=1, validity_seconds=-5)

        valid, _, err = verify_export_token(token, p_uuid, a_uuid)
        assert valid is False
        assert "expired" in err.lower()

    def test_streaming_zip_generation_and_manifest(self, archive_bytes):
        """Test that stream_analysis_zip produces a valid archive with verified MANIFEST.json."""
        zip_bytes = archive_bytes
        assert len(zip_bytes) > 10000

        # Open and inspect archive
        archive = zipfile.ZipFile(io.BytesIO(zip_bytes))
        namelist = archive.namelist()

        # Find root folder
        root_name = namelist[0].split("/")[0]
        assert "resoflow_test_cest" in root_name

        # Verify required core files exist
        assert f"{root_name}/MANIFEST.json" in namelist
        assert f"{root_name}/README.txt" in namelist
        assert f"{root_name}/report.pdf" in namelist
        assert f"{root_name}/fitted_parameters.csv" in namelist
        assert f"{root_name}/fitted_parameters.json" in namelist
        assert f"{root_name}/derived_kinetics.csv" in namelist
        assert any(n.startswith(f"{root_name}/inputs/") for n in namelist)
        assert any(n.startswith(f"{root_name}/chemex_output/") for n in namelist)

        # Cryptographic verification against MANIFEST.json
        manifest_data = json.loads(archive.read(f"{root_name}/MANIFEST.json").decode("utf-8"))
        assert "files" in manifest_data

        for rel_path, expected_sha in manifest_data["files"].items():
            full_arch_path = f"{root_name}/{rel_path}"
            assert full_arch_path in namelist, f"Manifest entry {full_arch_path} missing in archive"
            file_bytes = archive.read(full_arch_path)
            actual_sha = hashlib.sha256(file_bytes).hexdigest()
            assert actual_sha == expected_sha, f"SHA-256 mismatch for {rel_path}"

    def test_readme_names_the_version_and_a_check_that_works(self, archive_bytes, tmp_path):
        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as archive:
            archive.extractall(tmp_path)
        folder = next(tmp_path.iterdir())
        readme = (folder / "README.txt").read_text(encoding="utf-8")
        assert f"resoFlow {RESOFLOW_VERSION}\n" in readme
        command = next(line.strip() for line in readme.splitlines() if line.strip().startswith("python3 -c"))

        def check() -> str:
            return subprocess.run(["sh", "-c", command], cwd=folder, capture_output=True, text=True, check=True).stdout.strip()

        assert check() == "OK"
        (folder / "derived_kinetics.csv").write_text("changed", encoding="utf-8")
        (folder / "report.pdf").unlink()
        assert sorted(check().splitlines()) == ["derived_kinetics.csv", "report.pdf"]

    def test_deterministic_reproducibility(self, archive_bytes):
        """
        Verify that streaming the ZIP archive twice over unchanged inputs produces
        100% byte-identical archives.
        """
        zip1 = archive_bytes
        zip2 = _archive()

        # Assert byte-for-byte identity
        assert len(zip1) == len(zip2)
        assert zip1 == zip2
        assert hashlib.sha256(zip1).hexdigest() == hashlib.sha256(zip2).hexdigest()


def test_reports_name_the_chemex_that_made_the_fit(tmp_path):
    """Not the one installed now, which may be newer."""
    shutil.copytree(TREES_2026_9 / "single_step", tmp_path / "Output")
    record = tmp_path / "Output" / "run_info" / "run.toml"
    text = record.read_text(encoding="utf-8")
    assert 'chemex = "2026.9.2"' in text
    record.write_text(text.replace('chemex = "2026.9.2"', 'chemex = "2026.9.1"'), encoding="utf-8")
    assert extract_report_provenance(tmp_path).chemex_version == "2026.9.1"


@pytest.mark.parametrize("name, sets", [("stat_fit", 1), ("two_temperatures", 2)])
def test_derived_kinetics_of_the_archive_are_those_of_the_report(tmp_path, monkeypatch, name, sets):
    """The errors come from the samples in both."""
    monkeypatch.setattr("app.services.export.zip_export._report_pdf", lambda *args, **kwargs: b"%PDF")
    run_dir = tmp_path / name
    shutil.copytree(TREES_2026_9 / name, run_dir / "Output")  # reading the samples writes beside them
    report = build_report_model(run_dir, name, "CEST").derived_kinetics
    assert len(report) == 4 * sets
    assert {result.propagation_method for result in report.values()} == {"RESAMPLED"}

    archive = zipfile.ZipFile(io.BytesIO(b"".join(stream_analysis_zip(run_dir, name, "CEST", include_plots=False))))
    files = {Path(entry).name: entry for entry in archive.namelist()}
    exported = json.loads(archive.read(files["fitted_parameters.json"]))["derived_kinetics"]
    rows = list(csv.DictReader(io.StringIO(archive.read(files["derived_kinetics.csv"]).decode())))
    assert list(exported) == list(report) and len(rows) == len(report)
    for row, (key, result) in zip(rows, report.items()):
        quantity, comma, conditions = key.partition(",")
        assert row["quantity"] == quantity.upper() + comma + conditions
        assert row["propagation_method"] == exported[key]["propagation_method"] == "RESAMPLED"
        for field in ("value", "err_low", "err_high"):
            assert float(row[field]) == exported[key][field] == getattr(result, field)
        for field in ("err_low_95", "err_high_95", "n_samples", "correlation_r"):
            assert exported[key][field] == getattr(result, field)
