"""
Integration test running ChemEx with STATISTICS block emitted by method_emitter
and validating extraction via statistics_parser.
"""

import re
import subprocess
from pathlib import Path

import pytest

from app.services.fitting.chemex_parser import parse_chemex_run_parameters
from app.services.fitting.method_emitter import (
    MethodConfigModel,
    MethodStepModel,
    ParamSettingModel,
    StatisticsModel,
    emit_method_toml,
)
from app.services.fitting.statistics_parser import parse_statistics_directory

# A fit of residue 15 of ChemEx's CPMG_15N_IP example, with its input files and measured points.
EXAMPLE = Path(__file__).parent / "fixtures" / "chemex_trees" / "single_step"


def _write_inputs(folder: Path) -> list[Path]:
    """Write the experiment and data files of residue 15 at both fields; return the experiment files."""
    experiments = []
    for source in sorted((EXAMPLE / "run_info" / "inputs" / "experiments").glob("*.toml")):
        rows = [line.split() for line in (EXAMPLE / "Data" / f"{source.stem}.dat").read_text().splitlines()]
        points = [row[:3] for row in rows if len(row) == 4 and row[0].isdigit()]
        assert len(points) > 10
        (folder / f"{source.stem}.out").write_text("".join("  ".join(row) + "\n" for row in points))

        text = source.read_text()
        text = re.sub(r"\[data\].*", "", text, flags=re.DOTALL)
        text += f'[data]\npath = "."\nerror = "file"\n\n[data.profiles]\n15N = "{source.stem}.out"\n'
        experiments.append(folder / source.name)
        experiments[-1].write_text(text)
    assert len(experiments) == 2
    return experiments


def test_chemex_monte_carlo_end_to_end(tmp_path: Path):
    """
    Run an actual mini ChemEx fitting run with 2 Monte Carlo replicates on residue 15.
    Verifies that ChemEx parses our emitted method.toml, finds the known result, performs MC
    refits, and our statistics_parser correctly ingests the outputs.
    """
    experiments = _write_inputs(tmp_path)

    # 1. Emit method TOML with Monte Carlo replicates = 2 on residue 15
    config = MethodConfigModel(
        steps=[
            MethodStepModel(
                name="STEP1",
                parameters=[
                    ParamSettingModel(name="PB", mode="fit"),
                    ParamSettingModel(name="KEX_AB", mode="fit"),
                ],
                residue_mode="include",
                residues=[15],
                statistics=StatisticsModel(mc=2),
            )
        ]
    )
    method_file = tmp_path / "method.toml"
    method_file.write_text(emit_method_toml(config))
    output_dir = tmp_path / "Output"

    # 2. Run ChemEx CLI
    cmd = [
        "chemex",
        "fit",
        "-e",
        *map(str, experiments),
        "-p",
        str(EXAMPLE / "run_info" / "inputs" / "parameters" / "parameters.toml"),
        "-m",
        str(method_file),
        "-o",
        str(output_dir),
    ]
    proc = subprocess.run(cmd, cwd=tmp_path, capture_output=True, text=True)
    assert proc.returncode == 0, f"ChemEx failed with error:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"

    # 3. The fit agrees with the stored one of the same data
    fitted, known = (parse_chemex_run_parameters(str(run))["globals"] for run in (output_dir, EXAMPLE))
    assert fitted["kex_ab"]["value"] == pytest.approx(known["kex_ab"]["value"], rel=0.01)
    assert fitted["pb"]["value"] == pytest.approx(known["pb"]["value"], rel=0.01)

    # 4. Verify statistics parser extracts results
    stat_res = parse_statistics_directory(str(output_dir))
    assert stat_res["has_statistics"] is True
    assert "monte_carlo" in stat_res["methods"]

    mc = stat_res["methods"]["monte_carlo"]
    assert mc["sample_count"] == 2
    assert mc["status"] == "completed"
    assert "PB" in mc["summary"]
    assert "KEX_AB" in mc["summary"]
    assert mc["summary"]["PB"]["median"] is not None
    assert mc["summary"]["PB"]["std"] is not None
