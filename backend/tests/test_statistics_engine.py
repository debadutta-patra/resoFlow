import tempfile
from pathlib import Path
import numpy as np
import pytest

from app.services.fitting import statistics_engine
from app.services.fitting.statistics_engine import (
    compute_parameter_summary,
    compute_freedman_diaconis_bins,
    compute_parameter_histogram,
    compute_joint_2d_distribution,
    compute_correlation_matrix,
    propagate_derived_quantities,
    save_replicates_npz,
    save_mcmc_chains_npz,
    load_replicates_or_fallback,
    parse_tsv_samples_matrix,
)


def test_compute_parameter_summary_accuracy():
    np.random.seed(42)
    # Generate 1000 samples with mean 100, std 10
    col1 = np.random.normal(100.0, 10.0, size=1000)
    # Generate skewed log-normal samples
    col2 = np.random.lognormal(mean=2.0, sigma=0.5, size=1000)

    replicates = np.column_stack([col1, col2])
    param_names = ["KEX_AB", "PB"]
    det_vals = {"KEX_AB": 100.2, "PB": 7.38}

    summary = compute_parameter_summary(replicates, param_names, deterministic_values=det_vals)

    assert "KEX_AB" in summary
    assert "PB" in summary

    kex = summary["KEX_AB"]
    assert kex["sample_count"] == 1000
    assert kex["mean"] == pytest.approx(100.0, abs=1.0)
    assert kex["median"] == pytest.approx(100.0, abs=1.0)
    assert kex["standard_deviation"] == pytest.approx(10.0, abs=0.8)
    assert kex["std_dev"] == kex["standard_deviation"]
    assert kex["std"] == kex["standard_deviation"]
    assert kex["sem"] == pytest.approx(10.0 / np.sqrt(1000), abs=0.1)
    assert kex["percentile_95_lower"] < kex["median"] < kex["percentile_95_upper"]
    assert kex["deterministic_value"] == 100.2
    assert kex["bias"] is not None

    pb = summary["PB"]
    assert pb["is_skewed"] is True  # Log-normal distribution is skewed
    assert pb["skew"] > 0.45
    assert pb["asymmetric_upper"] > pb["asymmetric_lower"]


def test_freedman_diaconis_histogram():
    np.random.seed(42)
    samples = np.random.normal(50.0, 5.0, size=500)
    replicates = samples[:, np.newaxis]
    param_names = ["R2_A"]

    hist = compute_parameter_histogram(replicates, param_names, "R2_A", deterministic_value=50.1)
    assert hist is not None
    assert hist["parameter_name"] == "R2_A"
    assert hist["sample_count"] == 500
    assert len(hist["counts"]) == len(hist["bin_centers"])
    assert len(hist["bin_edges"]) == len(hist["counts"]) + 1
    assert sum(hist["counts"]) == 500
    assert hist["deterministic_value"] == 50.1


def test_joint_2d_distribution_and_correlation():
    np.random.seed(42)
    x = np.random.normal(100.0, 10.0, size=500)
    y = -0.8 * x + np.random.normal(0.0, 2.0, size=500)
    replicates = np.column_stack([x, y])
    param_names = ["KEX_AB", "R2_A"]

    joint = compute_joint_2d_distribution(replicates, param_names, "KEX_AB", "R2_A", bins=20)
    assert joint is not None
    assert joint["correlation_r"] == pytest.approx(-0.97, abs=0.05)
    assert len(joint["counts_2d"]) == 20
    assert len(joint["counts_2d"][0]) == 20

    corr = compute_correlation_matrix(replicates, param_names)
    assert corr["matrix"][0][0] == 1.0
    assert corr["matrix"][1][1] == 1.0
    assert corr["matrix"][0][1] == pytest.approx(-0.97, abs=0.05)
    assert corr["matrix"][1][0] == corr["matrix"][0][1]


def test_derived_quantity_propagation():
    # Test that k_ab = k_ex * p_B and tau_b = 1 / (k_ex * (1 - p_B)) are preserved per replicate
    kex = np.array([400.0, 500.0, 600.0])
    pb = np.array([0.01, 0.02, 0.03])
    replicates = np.column_stack([kex, pb])
    param_names = ["[KEX_AB]", "[PB]"]

    derived = propagate_derived_quantities(replicates, param_names)
    assert "KAB" in derived
    assert "KBA" in derived
    assert "TAU_B_MS" in derived

    expected_kab = kex * pb
    expected_kba = kex * (1.0 - pb)
    expected_tau_b_ms = (1.0 / expected_kba) * 1000.0

    np.testing.assert_allclose(derived["KAB"], expected_kab)
    np.testing.assert_allclose(derived["KBA"], expected_kba)
    np.testing.assert_allclose(derived["TAU_B_MS"], expected_tau_b_ms)


def test_npz_persistence_and_fallback():
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        mc_dir = tmp_path / "MonteCarlo"
        mc_dir.mkdir()

        # 1. Write mock samples.tsv
        tsv_file = mc_dir / "samples.tsv"
        tsv_content = (
            "[CS_A, NUC->14N]\t[KEX_AB]\tchisqr\n"
            "113.62\t450.1\t350.2\n"
            "113.64\t452.3\t348.1\n"
            "113.61\t448.9\t352.0\n"
        )
        tsv_file.write_text(tsv_content, encoding="utf-8")

        # 2. Test parse_tsv_samples_matrix
        p_names, rep_mat, chisqr = parse_tsv_samples_matrix(tsv_file)
        assert p_names == ["[CS_A, NUC->14N]", "[KEX_AB]"]
        assert rep_mat.shape == (3, 2)
        assert len(chisqr) == 3

        # 3. Test load_replicates_or_fallback (which should cache replicates.npz)
        data = load_replicates_or_fallback(mc_dir, "MonteCarlo")
        assert data is not None
        assert data["replicates"].shape == (3, 2)
        assert data["parameter_names"] == ["[CS_A, NUC->14N]", "[KEX_AB]"]

        # Confirm replicates.npz was created
        assert (mc_dir / "replicates.npz").is_file()

        # 4. Load directly from the cached .npz
        data_cached = load_replicates_or_fallback(mc_dir, "MonteCarlo")
        assert data_cached is not None
        np.testing.assert_allclose(data_cached["replicates"], rep_mat)


def test_mcmc_chain_persistence():
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        mcmc_dir = tmp_path / "MCMC"
        mcmc_dir.mkdir()

        # 4 walkers, 10 steps, 2 parameters
        chains = np.random.normal(50.0, 2.0, size=(4, 10, 2))
        param_names = ["KEX_AB", "PB"]

        npz_file = mcmc_dir / "mcmc_chains.npz"
        save_mcmc_chains_npz(npz_file, chains, param_names, discarded_steps=5, thin=2)

        data = load_replicates_or_fallback(mcmc_dir, "MCMC")
        assert data is not None
        assert data["is_mcmc"] is True
        assert data["chains"].shape == (4, 10, 2)
        assert data["replicates"].shape == (40, 2)  # Flattened draws
        assert data["metadata"]["discarded_steps"] == 5
        assert data["metadata"]["thin"] == 2


def _old_archive(folder: Path, chains: np.ndarray) -> Path:
    """The compressed sample file that versions up to 2026.12 wrote."""
    folder.mkdir()
    path = folder / "mcmc_chains.npz"
    np.savez_compressed(path, chains=chains, parameter_names=np.array(["[KEX_AB]", "[PB]", "[R2_A, NUC->14N]"]))
    return path


@pytest.mark.parametrize("compressed", [True, False])
def test_mapped_samples_equal_the_loaded_ones(tmp_path, compressed):
    chains = np.random.default_rng(0).normal(size=(4, 50, 3))
    folder = tmp_path / "MCMC"
    path = _old_archive(folder, chains)
    if not compressed:
        save_mcmc_chains_npz(path, chains, ["[KEX_AB]", "[PB]", "[R2_A, NUC->14N]"])
    loaded = load_replicates_or_fallback(folder, "mcmc")
    mapped = load_replicates_or_fallback(folder, "mcmc", mapped=True)
    np.testing.assert_array_equal(loaded["chains"], chains)
    np.testing.assert_array_equal(mapped["replicates"], loaded["replicates"])
    assert mapped["parameter_names"] == loaded["parameter_names"]
    assert compute_parameter_histogram(mapped["replicates"], mapped["parameter_names"], "PB") == (
        compute_parameter_histogram(loaded["replicates"], loaded["parameter_names"], "PB")
    )


def test_mapped_samples_are_not_read_into_memory(tmp_path):
    path = tmp_path / "MCMC" / "mcmc_chains.npz"
    save_mcmc_chains_npz(path, np.ones((2, 5, 1)), ["PB"])
    array = statistics_engine._map_npz_array(path, "chains")
    while not isinstance(array, np.memmap):  # AttributeError if it was copied
        array = array.base
        assert array is not None


def test_mapped_replicates_with_pickled_objects_are_refused(tmp_path):
    folder = tmp_path / "MonteCarlo"
    folder.mkdir()
    np.savez(folder / "replicates.npz", replicates=np.array([{"a": 1}], dtype=object), parameter_names=np.array(["p"]))
    assert load_replicates_or_fallback(folder, "MonteCarlo", mapped=True) is None


def test_old_sample_files_are_uncompressed_only_when_asked(tmp_path):
    chains = np.random.default_rng(0).normal(size=(4, 50, 3))
    path = _old_archive(tmp_path / "MCMC", chains)
    with statistics_engine.shared_replicates():
        load_replicates_or_fallback(path.parent, "MCMC")
    assert statistics_engine._is_compressed(path)
    with statistics_engine.shared_replicates(uncompress=True):
        load_replicates_or_fallback(path.parent, "MCMC")
    assert not statistics_engine._is_compressed(path)
    assert [f.name for f in path.parent.iterdir()] == ["mcmc_chains.npz"]  # no temporary file
    np.testing.assert_array_equal(load_replicates_or_fallback(path.parent, "MCMC")["chains"], chains)


def test_failed_write_keeps_the_old_sample_file(tmp_path, monkeypatch):
    path = _old_archive(tmp_path / "MCMC", np.ones((2, 5, 3)))
    before = path.read_bytes()

    def full_disk(f, **arrays):
        f.write(b"part")
        raise OSError("No space left on device")

    monkeypatch.setattr(np, "savez", full_disk)
    with statistics_engine.shared_replicates(uncompress=True):
        assert load_replicates_or_fallback(path.parent, "MCMC")["replicates"].shape == (10, 3)
    assert path.read_bytes() == before
    assert len(list(path.parent.iterdir())) == 1


@pytest.mark.parametrize(
    "rows, expected",
    [
        ("1.5\t2\t9\n\n3\tnan\t8\n", [[1.5, 2.0], [3.0, np.nan]]),  # numpy's reader
        ("1.5\t2\t9\n3\t\t8\n", [[1.5, 2.0], [3.0, np.nan]]),  # a value is missing
        ("1.5\tfailed\t9\n", [[1.5, np.nan]]),
        ("1.5\n", [[1.5, np.nan]]),  # the run stopped while it wrote the row
        ("", None),
    ],
)
def test_samples_tsv_with_and_without_gaps(tmp_path, rows, expected):
    path = tmp_path / "samples.tsv"
    path.write_text("[KEX_AB]\t[PB]\tchisqr\n" + rows)
    names, samples, chisqr = parse_tsv_samples_matrix(path)
    assert names == ["[KEX_AB]", "[PB]"]
    if expected is None:
        assert samples.shape[0] == 0
    else:
        np.testing.assert_array_equal(samples, expected)
        assert chisqr is None or len(chisqr) <= len(samples)


def test_first_read_of_mcmc_samples_equals_the_later_ones(tmp_path):
    """The first one comes from samples.tsv, the later ones from the file made of it."""
    (tmp_path / "samples.tsv").write_text("[KEX_AB]\t[PB]\n" + "".join(f"{i}.5\t0.{i}\n" for i in range(6)))
    (tmp_path / "diagnostics.toml").write_text("walkers = 2\ndiscarded_steps = 4\nthin = 3\n")
    first, later = (load_replicates_or_fallback(tmp_path, "MCMC") for _ in range(2))
    assert first["metadata"] == later["metadata"] == {"walkers": 2, "steps": 3, "discarded_steps": 4, "thin": 3}
    np.testing.assert_array_equal(first["chains"], later["chains"])
