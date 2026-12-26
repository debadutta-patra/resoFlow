"""Per-plane fit statistics, cluster surfaces and plane values of a fitted spectrum."""

import json
from types import SimpleNamespace

import nmrglue as ng
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from lmfit.minimizer import Minimizer
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import database, models, security
from app.main import app
from app.services.fitting import cluster_surfaces, fitting, service
from app.services.fitting.experiments.cest_builder import build_cest_experiment
from app.services.fitting.experiments.cpmg_builder import build_cpmg_experiment
from app.services.fitting.fit_check import mark_problems, peak_problem
from app.services.fitting.fitting import (
    Config,
    FitPeaksArgs,
    FitPeaksInput,
    fit_cluster_of_peaks,
    prepare_group_of_peaks_for_fitting,
    rename_columns_for_compatibility,
)
from app.services.fitting.io import join_overlapping_clusters
from app.services.fitting.lineshapes import (
    Lineshape,
    calculate_lineshape_specific_height_and_fwhm,
    calculate_peak_centers_in_ppm,
    calculate_peak_linewidths_in_hz,
    gaussian_lorentzian,
    pv_pv,
    pvoigt2d,
    voigt2d,
)
from app.services.fitting.plane_axis import plane_axis
from app.services.fitting.service import _ensure_derived_columns, results_to_serializable
from app.services.json_sync import save_fitting_to_json

NOISE = 1000.0
SHAPE = (5, 64, 128)
DISTORTED = 2
PEAKS = [("10ALA", 60.0, 30.0), ("17LEU", 67.0, 34.0)]


def _grid():
    return np.array(np.meshgrid(np.arange(SHAPE[2]), np.arange(SHAPE[1])))


def _planes(scales):
    """The two peaks, with one scale per plane, and noise."""
    data = np.random.default_rng(1).normal(0, NOISE, SHAPE)
    for plane, scale in enumerate(scales):
        for _, x, y in PEAKS:
            data[plane] += pvoigt2d(_grid(), scale * 2e6, x, y, 2.0, 1.5, 0.5).reshape(SHAPE[1:])
    return data


def _write_spectrum(data, folder):
    udic = {"ndim": 3}
    axes = [("ID", 1.0, 1.0, 1.0), ("15N", 1800.0, 60.8, 118 * 60.8), ("HN", 8000.0, 600.0, 8 * 600.0)]
    for i, (label, sw, obs, car) in enumerate(axes):
        udic[i] = dict(label=label, sw=sw, obs=obs, car=car, size=SHAPE[i], complex=False,
                       encoding="direct" if i == 2 else "states", time=False, freq=True)
    path = folder / "test.ft2"
    dic = ng.pipe.create_dic(udic)
    dic["FDPIPEFLAG"] = 1.0  # one file for all planes
    ng.pipe.write(str(path), dic, data.astype("float32"), overwrite=True)
    return str(path)


@pytest.fixture(scope="module")
def spectrum_path(tmp_path_factory):
    """Two overlapping peaks in five planes; one plane holds a signal the model does not know."""
    data = _planes([1.0, 0.5, 0.4, 0.1, 0.5])
    data[DISTORTED] += pvoigt2d(_grid(), 4e5, 56.0, 33.0, 1.0, 1.0, 0.0).reshape(SHAPE[1:])
    return _write_spectrum(data, tmp_path_factory.mktemp("spectrum"))


CEST_DIP = [1.0, 0.5, 0.1, -0.05, 0.5]
INTENSITY = 1000.0  # brings the amplitudes to 1e9, as in recorded spectra


@pytest.fixture(scope="module")
def dip_path(tmp_path_factory):
    """The peaks pass through zero and come back, like the dip of a CEST profile."""
    return _write_spectrum(INTENSITY * _planes(CEST_DIP), tmp_path_factory.mktemp("dip"))


def _fit(path, to_fix=("fraction", "sigma", "center"), lineshape=Lineshape.PV, method="leastsq", noise=25 * NOISE,
         peaks=PEAKS, **columns):
    spectrum = cluster_surfaces.read_planes(path)
    peaks = _ensure_derived_columns(
        pd.DataFrame([
            {"INDEX": i, "ASS": name, "CLUSTID": 3, "MEMCNT": 2,
             "X_PPM": spectrum.uc_f2.ppm(x), "Y_PPM": spectrum.uc_f1.ppm(y),
             "X_RADIUS_PPM": 0.8, "Y_RADIUS_PPM": 3.0, **columns}
            for i, (name, x, y) in enumerate(peaks)
        ]),
        spectrum,
    )
    args = FitPeaksArgs(noise=noise, uc_dics={}, lineshape=lineshape, to_fix=list(to_fix),
                        noise_sigma=cluster_surfaces.spectrum_noise(spectrum.data))
    fit_input = FitPeaksInput(args=args, data=spectrum.data, config=Config(method), plane_numbers=list(range(SHAPE[0])))
    df = rename_columns_for_compatibility(
        fit_cluster_of_peaks(prepare_group_of_peaks_for_fitting(3, peaks, fit_input))
    )
    df["lineshape"] = lineshape.value
    df = calculate_lineshape_specific_height_and_fwhm(lineshape, df)
    df = calculate_peak_linewidths_in_hz(calculate_peak_centers_in_ppm(df, spectrum), spectrum)
    return results_to_serializable(df)


@pytest.fixture()
def peaklist(spectrum_path, tmp_path, monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    models.Base.metadata.create_all(bind=engine)
    monkeypatch.setattr(service, "SessionLocal", sessionmaker(bind=engine))
    spectrum = cluster_surfaces.read_planes(spectrum_path)
    rows = [f"{name} {spectrum.uc_f1.ppm(y)} {spectrum.uc_f2.ppm(x)}" for name, x, y in PEAKS]
    path = tmp_path / "peaks.list"
    path.write_text("\n".join(["Assignment w1 w2", *rows]) + "\n")
    return str(path)


def _save(rows, folder, uuid="abc"):
    spectrum = SimpleNamespace(spectrum_uuid=uuid, id=1, project=None)
    summary = {
        "total_peaks_fitted": 2, "total_clusters": 1, "total_planes": SHAPE[0],
        "avg_chisqr": 1.0, "statistics_per_plane": True,
    }
    return save_fitting_to_json(spectrum, str(folder), rows, summary, fitting_dir=str(folder / "fit"))


def _chi_square(surface):
    values = [value for row in surface["residuals"] for value in row if value is not None]
    return sum((value / surface["noise_sigma"]) ** 2 for value in values)


def _clusters(json_path):
    with open(json_path) as f:
        return cluster_surfaces.group_by_cluster(cluster_surfaces.flatten_results(json.load(f)["results"]))


def test_noise_is_recovered(spectrum_path):
    data = cluster_surfaces.read_planes(spectrum_path).data
    assert cluster_surfaces.spectrum_noise(data) == pytest.approx(NOISE, rel=0.1)
    assert cluster_surfaces.spectrum_noise(np.zeros(SHAPE)) is None


def test_each_plane_keeps_its_own_statistics(spectrum_path):
    rows = [row for row in _fit(spectrum_path) if row["assignment"] == "10ALA"]
    redchi = [row["redchi"] for row in sorted(rows, key=lambda r: r["plane"])]
    assert int(np.argmax(redchi)) == DISTORTED
    assert redchi[DISTORTED] > 3
    assert all(value == pytest.approx(1.0, abs=0.35) for i, value in enumerate(redchi) if i != DISTORTED)


@pytest.mark.parametrize("to_fix", [("fraction", "sigma", "center"), ()])
def test_saved_fit_reproduces_chi_square_of_every_plane(spectrum_path, tmp_path, to_fix):
    """Holds only if window, model and the parameters saved for each plane are those of the fit."""
    clusters = _clusters(_save(_fit(spectrum_path, to_fix), tmp_path))
    spectrum = cluster_surfaces.read_planes(spectrum_path)
    for plane, peaks in clusters[3].items():
        surface = cluster_surfaces.cluster_surface(spectrum, clusters[3], 3, plane)
        points = sum(value is not None for row in surface["experimental"] for value in row)
        assert points == peaks[0]["ndata"]
        assert _chi_square(surface) == pytest.approx(peaks[0]["chisqr"], rel=1e-3)


@pytest.mark.parametrize("lineshape", [Lineshape.G, Lineshape.L, Lineshape.V, Lineshape.PV_PV])
def test_surface_matches_the_fit_for_other_lineshapes(spectrum_path, tmp_path, lineshape):
    clusters = _clusters(_save(_fit(spectrum_path, lineshape=lineshape), tmp_path))
    surface = cluster_surfaces.cluster_surface(cluster_surfaces.read_planes(spectrum_path), clusters[3], 3, 0)
    peak = clusters[3][0][0]
    assert _chi_square(surface) == pytest.approx(peak["chisqr"], rel=1e-3)


def test_shape_is_saved_per_plane_only_when_it_changes(spectrum_path, tmp_path):
    fixed = json.load(open(_save(_fit(spectrum_path), tmp_path)))["results"][0]
    assert "center_x" in fixed and "center_x" not in fixed["planes"][0]
    free = json.load(open(_save(_fit(spectrum_path, ()), tmp_path)))["results"][0]
    centres = [plane["center_x"] for plane in free["planes"]]
    assert len(set(centres)) == SHAPE[0]
    assert free["center_x"] == centres[0]


def test_residuals_of_each_peak(spectrum_path, tmp_path):
    clusters = _clusters(_save(_fit(spectrum_path), tmp_path))
    spectrum = cluster_surfaces.read_planes(spectrum_path)
    residuals = cluster_surfaces.peak_residuals(spectrum, clusters)[3]
    assert len(residuals) == len(PEAKS)
    for (_, x, y), peak in zip(PEAKS, residuals):
        assert len(peak["at_top"]) == SHAPE[0]
        for plane, value in enumerate(peak["at_top"]):
            model = cluster_surfaces.model_surface(clusters[3][plane], np.array([[[x]], [[y]]]))[0, 0]
            assert value == pytest.approx(spectrum.data[plane, int(y), int(x)] - model, rel=1e-4)


def test_largest_residual_finds_a_signal_beside_the_peak(spectrum_path, tmp_path):
    """The residual at the top does not see it."""
    clusters = _clusters(_save(_fit(spectrum_path), tmp_path))
    first, _ = cluster_surfaces.peak_residuals(cluster_surfaces.read_planes(spectrum_path), clusters)[3]
    assert first["largest"]["plane"] == DISTORTED
    assert first["largest"]["residual"] > 10 * NOISE
    assert abs(first["at_top"][DISTORTED]) < 3 * NOISE


def test_quality_factor(spectrum_path, dip_path, tmp_path):
    def quality(path, folder, **changes):
        (tmp_path / folder).mkdir()
        clusters = _clusters(_save(_fit(path, noise=1.0), tmp_path / folder))
        for peaks in clusters[3].values():
            for peak in peaks:
                peak.update({key: change(peak[key]) for key, change in changes.items()})
        return cluster_surfaces.peak_residuals(cluster_surfaces.read_planes(path), clusters)[3]

    # Only noise is left, also in the planes where the peak is gone.
    for peak in quality(dip_path, "good"):
        assert 0 < peak["q"] == pytest.approx(peak["q_noise"], rel=0.15)
    # A line without height misses all of the data, and one of the wrong width some of it.
    for peak in quality(dip_path, "none", amp=lambda _: 0.0):
        assert peak["q"] == pytest.approx(1.0)
    for peak in quality(dip_path, "wide", sigma_x=lambda sigma: 1.3 * sigma):
        assert 2 * peak["q_noise"] < peak["q"] < 0.5
    # The unknown signal lies beside the first peak.
    first, second = quality(spectrum_path, "neighbour")
    assert first["q"] > 1.5 * first["q_noise"] and first["q"] > second["q"]


def test_a_lost_peak_shows_what_the_fit_misses(spectrum_path, tmp_path):
    clusters = _clusters(_save(_fit(spectrum_path), tmp_path))
    spectrum = cluster_surfaces.read_planes(spectrum_path)
    clusters[3][0][0]["center_x"] = 7.9e4
    _, x, y = PEAKS[0]
    residual = cluster_surfaces.peak_residuals(spectrum, clusters)[3][0]["at_top"][0]
    assert residual == pytest.approx(spectrum.data[0, int(y), int(x)], rel=0.1)
    for key in ("X_AXISf", "Y_AXISf"):
        clusters[3][0][0].pop(key)
    assert cluster_surfaces.peak_residuals(spectrum, clusters)[3][0]["at_top"][0] is None


def test_flat_results_are_read_too():
    rows = [{"clustid": 1, "plane": 0}, {"clustid": 1, "plane": 1}]
    assert cluster_surfaces.flatten_results(rows) == rows
    assert list(cluster_surfaces.group_by_cluster(rows)[1]) == [0, 1]


def _values(rows, field):
    return [row[field] for row in sorted(rows, key=lambda r: (r["assignment"], r["plane"]))]


class TestNeighbours:
    """Peaks whose windows reach each other are fitted together, whatever cluster they were given."""

    def _table(self, spectrum, positions, clusters, radius=8.0):
        return _ensure_derived_columns(
            pd.DataFrame([
                {"INDEX": i, "ASS": f"{i}ALA", "CLUSTID": cluster,
                 "X_PPM": spectrum.uc_f2.ppm(x), "Y_PPM": spectrum.uc_f1.ppm(y),
                 "X_RADIUS_PPM": radius / spectrum.pt_per_ppm_f2, "Y_RADIUS_PPM": 5.0 / spectrum.pt_per_ppm_f1}
                for i, ((x, y), cluster) in enumerate(zip(positions, clusters))
            ]),
            spectrum,
        )

    def test_windows_that_reach_a_neighbour_are_joined(self, spectrum_path):
        spectrum = cluster_surfaces.read_planes(spectrum_path)
        # 0-1 and 1-2 are 10 points apart, 3 is 14 points from 2; the window has a radius of 8.
        table = self._table(spectrum, [(20, 30), (30, 30), (40, 30), (54, 30), (90, 50)], [7, 4, 9, 2, 2])
        join_overlapping_clusters(table)
        assert table["CLUSTID"].tolist() == [4, 4, 4, 2, 2]
        assert table["MEMCNT"].tolist() == [3, 3, 3, 2, 2]

    def test_a_larger_window_reaches_further(self, spectrum_path):
        spectrum = cluster_surfaces.read_planes(spectrum_path)
        for radius, expected in ((6.0, [1, 2]), (7.0, [1, 1])):
            table = self._table(spectrum, [(20, 30), (30, 30)], [1, 2], radius)
            join_overlapping_clusters(table)
            assert table["CLUSTID"].tolist() == expected

    def test_a_peak_without_a_cluster_stays_without_one(self, spectrum_path):
        table = self._table(cluster_surfaces.read_planes(spectrum_path), [(20, 30), (22, 30), (24, 30)], [5, None, 3])
        join_overlapping_clusters(table)
        assert table["CLUSTID"].fillna(-1).tolist() == [3, -1, 3]

    def test_a_single_cluster_fit_includes_the_neighbour(self, spectrum_path, peaklist):
        """The two peaks of the spectrum, in clusters of their own as an older table may have them."""
        spectrum = cluster_surfaces.read_planes(spectrum_path)
        table = self._table(spectrum, [(x, y) for _, x, y in PEAKS], [1, 2])
        reply = service.fit_single_cluster(
            spectrum_path, peaklist, cluster_id=2, peaks=results_to_serializable(table), peaklist_format="csv",
        )
        assert reply["cluster_id"] == 1
        assert len(reply["peak_annotations"]) == 2

    @pytest.mark.parametrize("source", ["sent", "saved table"])
    def test_a_full_fit_joins_the_clusters_of_an_older_table(self, spectrum_path, peaklist, tmp_path, monkeypatch, source):
        planes = cluster_surfaces.read_planes(spectrum_path)
        peaks = results_to_serializable(self._table(planes, [(x, y) for _, x, y in PEAKS] + [(100, 50)], [1, 2, 3]))
        db = service.SessionLocal()
        project = models.Project(name="P", local_directory_path=str(tmp_path), user_id=1)
        db.add(project)
        db.commit()
        table = tmp_path / "table.json"
        table.write_text(json.dumps({"peaks": peaks}))
        spectrum = models.Spectrum(name="S", project_id=project.id, file_path=spectrum_path,
                                   peaklist_path=peaklist, peaktable_json_path=str(table))
        db.add(spectrum)
        db.commit()
        monkeypatch.setattr("celery.canvas._chord.apply_async", lambda *_, **__: SimpleNamespace(id="task"))
        sent = []
        signature = service.fit_cluster_task.s
        monkeypatch.setattr(service.fit_cluster_task, "s", lambda data, *rest: sent.append(data) or signature(data, *rest))

        params = {"peaks": peaks} if source == "sent" else {"use_persistent_peaktable": True}
        job = service.dispatch_fitting_job(spectrum.id, project.id, {"peaklist_format": "sparky", **params}, db)
        assert job.total_clusters == 2
        assert [(data["CLUSTID"], len(data["peaks"])) for data in sent] == [(1, 2), (3, 1)]
        db.close()


class TestAlgorithms:
    """The algorithm chosen in the form is the one that runs, and its results can be used."""

    OTHERS = ["least_squares", "powell"]

    @pytest.fixture()
    def used(self, monkeypatch):
        """Methods given to lmfit, one per minimisation."""
        methods = []
        minimize = Minimizer.minimize

        def spy(self, method="leastsq", **kwargs):
            methods.append(method)
            return minimize(self, method=method, **kwargs)

        monkeypatch.setattr(Minimizer, "minimize", spy)
        return methods

    @pytest.mark.parametrize("method", ["leastsq", *OTHERS])
    def test_full_fit_uses_the_method_in_every_plane(self, spectrum_path, peaklist, used, method):
        spectrum = cluster_surfaces.read_planes(spectrum_path)
        peaks = [
            {"INDEX": i, "ASS": name, "CLUSTID": 3, "MEMCNT": 2,
             "X_PPM": spectrum.uc_f2.ppm(x), "Y_PPM": spectrum.uc_f1.ppm(y),
             "X_RADIUS_PPM": 0.8, "Y_RADIUS_PPM": 3.0}
            for i, (name, x, y) in enumerate(PEAKS)
        ]
        rows = service.fit_cluster_task(
            {"CLUSTID": 3, "peaks": results_to_serializable(_ensure_derived_columns(pd.DataFrame(peaks), spectrum))},
            {
                "spectrum_path": spectrum_path, "peaklist_path": peaklist, "peaklist_format": "sparky",
                "plane_numbers": list(range(SHAPE[0])), "config": {"fit_method": method},
                "args": {"noise": 25 * NOISE, "noise_sigma": NOISE, "lineshape": "PV", "dims": [0, 1, 2],
                         "to_fix": ["fraction", "sigma", "center"]},
            },
            0,
        )
        assert used == [method] * (1 + SHAPE[0])  # shapes from all planes, then each plane
        assert {row["fit_method"] for row in rows} == {method}

    @pytest.mark.parametrize("method", ["leastsq", *OTHERS])
    def test_single_cluster_fit_uses_the_method(self, spectrum_path, peaklist, used, method):
        result = service.fit_single_cluster(
            spectrum_path, peaklist, cluster_id=1, peaklist_format="sparky",
            x_radius_ppm=0.8, y_radius_ppm=3.0, fit_method=method,
        )
        assert used == [method] * 2
        assert result["fit_stats"]["redchi"] == pytest.approx(1.0, abs=0.35)

    @pytest.mark.parametrize("method", OTHERS)
    def test_results_and_errors_agree_with_leastsq(self, spectrum_path, method):
        expected, rows = _fit(spectrum_path), _fit(spectrum_path, method=method)
        for field in ("amp", "height", "amp_err", "height_err"):
            assert _values(rows, field) == pytest.approx(_values(expected, field), rel=0.05), field

    @pytest.mark.parametrize("method", OTHERS)
    def test_free_shapes_agree_with_leastsq(self, spectrum_path, method):
        expected, rows = _fit(spectrum_path, ()), _fit(spectrum_path, (), method=method)
        assert _values(rows, "redchi") == pytest.approx(_values(expected, "redchi"), rel=0.01)
        assert _values(rows, "amp_err") == pytest.approx(_values(expected, "amp_err"), rel=0.05)

    @pytest.mark.parametrize("to_fix", [("fraction", "sigma", "center"), ()], ids=["fixed", "free"])
    @pytest.mark.parametrize("method", ["leastsq", *OTHERS])
    def test_every_plane_of_a_cest_dip_is_fitted(self, dip_path, method, to_fix):
        """A plane must not keep the amplitude of the plane before it, nor stay at zero."""
        rows = _fit(dip_path, to_fix, method=method, noise=100 * NOISE * INTENSITY)
        for row in rows:
            if to_fix or abs(CEST_DIP[row["plane"]]) > 0.1:  # free shapes need a signal
                expected = CEST_DIP[row["plane"]] * 2e6 * INTENSITY
                assert row["amp"] == pytest.approx(expected, abs=0.03 * 2e6 * INTENSITY), row["plane"]
                assert 0 < row["amp_err"] < 0.03 * 2e6 * INTENSITY

    def test_trust_region_does_not_stop_early(self, spectrum_path):
        """Without scaled steps it ends far from the minimum for a Voigt shape."""
        expected = _fit(spectrum_path, lineshape=Lineshape.V)
        rows = _fit(spectrum_path, lineshape=Lineshape.V, method="least_squares")
        assert _values(rows, "redchi") == pytest.approx(_values(expected, "redchi"), rel=0.01)

    @pytest.mark.parametrize("method", ["leastsq", *OTHERS])
    def test_errors_that_cannot_be_estimated_are_missing(self, spectrum_path, monkeypatch, method):
        """This model ignores its fraction, so the fit has no covariance when fraction is free."""
        monkeypatch.setattr(fitting, "get_lineshape_function", lambda _: gaussian_lorentzian)
        rows = _fit(spectrum_path, ("sigma", "center"), method=method)
        for field in ("amp_err", "height_err"):
            assert _values(rows, field) == [None] * 2 * SHAPE[0], field


class TestVoigt:
    """The Voigt model takes sigma as gamma; what it ignores must stay out of the fit."""

    # Fitted before the parameters were taken out of the fit, which must not change them.
    # 10ALA in planes 0-4, then 17LEU.
    VALUES = {
        "amp": [
            2155500, 1071900, 892010, 210120, 1069600,
            2084000, 1036300, 852580, 214690, 1048100,
        ],
        "height": [
            102800, 51120, 42542, 10021, 51011,
            104720, 52072, 42842, 10788, 52668,
        ],
    }

    @pytest.mark.parametrize("method", ["leastsq", *TestAlgorithms.OTHERS])
    def test_values_and_errors(self, spectrum_path, method):
        rows = _fit(spectrum_path, lineshape=Lineshape.V, method=method)
        for field, expected in self.VALUES.items():
            assert _values(rows, field) == pytest.approx(expected, rel=2e-3), field
        for row in rows:
            assert row["height_err"] / row["height"] == pytest.approx(row["amp_err"] / row["amp"])
            if row["plane"] != DISTORTED:  # the wrong shape adds to the noise of this fit
                assert NOISE / 5 < row["height_err"] < NOISE

    @pytest.mark.parametrize("to_fix", [("fraction", "sigma", "center"), ()])
    def test_saved_width_is_that_of_the_fitted_line(self, spectrum_path, to_fix):
        for row in _fit(spectrum_path, to_fix, lineshape=Lineshape.V):
            half = [voigt2d((row[f"fwhm_{axis}"] / 2 * (axis == "x"), row[f"fwhm_{axis}"] / 2 * (axis == "y")),
                            row["amp"], 0.0, 0.0, row["sigma_x"], row["sigma_y"]) for axis in "xy"]
            assert half == pytest.approx([row["height"] / 2] * 2, rel=1e-3)
            assert (row["gamma_x"], row["gamma_y"]) == (row["sigma_x"], row["sigma_y"])


class TestMissingErrors:
    """A plane whose fit gave no error gets the default uncertainty of the experiment."""

    @pytest.fixture()
    def spectrum(self, tmp_path):
        planes = [{"plane": i, "amp": 100.0, "amp_err": error} for i, error in enumerate([None, 5.0, None])]
        peak = {"assignment": "10ALA", "res_num": 10, "res_name": "ALA", "center_y_ppm": 118.0, "planes": planes}
        (tmp_path / "fit.json").write_text(json.dumps({"results": [peak]}))
        (tmp_path / "fq3list").write_text("117\n118\n")
        (tmp_path / "vclist").write_text("0\n1\n4\n")
        return SimpleNamespace(id=1, name="S", b0=600.0, b1=25.0, carrier=118.0, t_relax=0.04, vdlist_path=None,
                               results_json_path=str(tmp_path / "fit.json"),
                               f3list_path=str(tmp_path / "fq3list"), vclist_path=str(tmp_path / "vclist"))

    @pytest.mark.parametrize("build, module, default", [
        (build_cest_experiment, "cest_15n", 1.0),
        (build_cpmg_experiment, "cpmg_15n_ip", 2.0),
    ])
    def test_input_files_are_written(self, spectrum, tmp_path, build, module, default):
        build({"module_name": module}, spectrum, str(tmp_path / "data"), str(tmp_path / "exp" / "e.toml"), [], [])
        lines = [f.read_text().splitlines() for f in (tmp_path / "data").iterdir()]
        errors = [float(line.split()[-1]) for line in lines[0] if not line.startswith("#")]
        assert errors == [default, 5.0, default]


class TestStartingWidth:
    """A peak list without linewidths gives 20 Hz, a third of a point in this spectrum."""

    # Reduced chi-square of plane 0 at the best fit known; the peaks are not Gaussian.
    @pytest.mark.parametrize("lineshape, best", [(Lineshape.G, 7.77), (Lineshape.PV_PV, 1.39)])
    @pytest.mark.parametrize("method", ["leastsq", *TestAlgorithms.OTHERS])
    def test_the_peak_is_not_lost(self, spectrum_path, lineshape, best, method):
        rows = _fit(spectrum_path, lineshape=lineshape, method=method)
        for row in rows:
            _, x, y = next(peak for peak in PEAKS if peak[0] == row["assignment"])
            assert (row["center_x"], row["center_y"]) == pytest.approx((x, y), abs=0.1)
            if row["plane"] == 0:
                assert row["redchi"] == pytest.approx(best, rel=0.01)
        expected = _fit(spectrum_path, lineshape=lineshape)
        for field in ("amp", "height", "sigma_x", "sigma_y", "redchi"):
            assert _values(rows, field) == pytest.approx(_values(expected, field), rel=0.01), field


class TestPeakBetweenTwoPoints:
    """A line that is much too narrow passes close to every point, but is far too high between them."""

    CENTRE = (60.07, 30.48)
    WIDTH = 1.6
    LINEWIDTH_HZ = 88.0  # 3.1 points, the start from which the solver ends on the narrow line

    @pytest.fixture(scope="class")
    def path(self, tmp_path_factory):
        data = np.random.default_rng(1).normal(0, NOISE, SHAPE)
        for plane, scale in enumerate(CEST_DIP):
            data[plane] += pv_pv(_grid(), scale * 2e7, *self.CENTRE, 1.55, self.WIDTH / 2, 0.5, 0.5).reshape(SHAPE[1:])
        return _write_spectrum(data, tmp_path_factory.mktemp("between"))

    def _rows(self, path, **columns):
        return _fit(path, lineshape=Lineshape.PV_PV, peaks=[("39PHE", 60.06, 30.46)], XW_HZ=120.0,
                    YW_HZ=self.LINEWIDTH_HZ, **columns)

    def test_the_true_line_is_found(self, path):
        rows = self._rows(path)
        assert rows[0]["fwhm_y"] == pytest.approx(self.WIDTH, rel=0.01)
        assert rows[0]["amp"] == pytest.approx(2e7, rel=0.01)
        assert rows[0]["redchi"] == pytest.approx(1.0, abs=0.35)
        assert not any(peak_problem(row) for row in rows)

    def test_one_start_ends_on_a_line_that_is_too_narrow(self, path, monkeypatch):
        """Shows that the second start is needed, and that the check finds such a line in older fits."""
        found = self._rows(path)[0]
        monkeypatch.setattr(fitting, "with_wider_lines", lambda params: None)
        stuck = self._rows(path)[0]
        assert "narrower than one point" in peak_problem(stuck)
        assert stuck["height"] > 1.5 * found["height"]

    def test_the_shape_of_an_earlier_fit_can_change(self, path):
        """A saved peak table can hold a Lorentzian fraction of 1, a limit that a solver cannot leave."""
        row = self._rows(path, fraction_x=1.0, fraction_y=1.0)[0]
        assert (row["fraction_x"], row["fraction_y"]) == pytest.approx((0.5, 0.5), abs=0.05)


class TestLostPeaks:
    """A fit that lost its peak must say so, whatever its height and amplitude look like."""

    GOOD = {"X_AXISf": 60.0, "Y_AXISf": 30.0, "x_radius": 8.0, "y_radius": 5.0, "lineshape": "PV",
            "center_x": 60.4, "center_y": 29.8, "sigma_x": 2.0, "sigma_y": 1.5}

    @pytest.mark.parametrize("change, reason", [
        ({}, None),
        ({"center_x": 1037185.0}, "outside"),
        ({"center_x": 66.0, "center_y": 34.0}, "outside"),  # inside the box, outside the ellipse
        ({"sigma_x": 0.146}, "narrower"),
        ({"sigma_y": 5.1}, "wider"),
        ({"sigma_x": 0.4}, "narrower"),
        ({"sigma_x": 0.4, "lineshape": "V"}, None),  # a Voigt line is 3.6 sigma wide
        ({"x_radius": None}, None),
        ({"X_AXISf": None}, None),
        ({"sigma_x": None}, None),
    ])
    def test_reasons(self, change, reason):
        problem = peak_problem({**self.GOOD, **change})
        assert reason in problem if reason else problem is None

    @pytest.mark.parametrize("lineshape", [Lineshape.G, Lineshape.L, Lineshape.PV, Lineshape.PV_PV, Lineshape.V])
    def test_good_fits_have_no_problem(self, spectrum_path, lineshape):
        assert [peak_problem(row) for row in _fit(spectrum_path, lineshape=lineshape)] == [None] * 2 * SHAPE[0]

    @pytest.mark.parametrize("method", ["leastsq", *TestAlgorithms.OTHERS])
    def test_fits_that_start_too_narrow_are_found(self, spectrum_path, tmp_path, monkeypatch, method):
        """These fits did lose their peaks before the starting width had a minimum."""
        monkeypatch.setattr(fitting, "MIN_STARTING_WIDTH", 0.0)
        path = _save(_fit(spectrum_path, lineshape=Lineshape.G, method=method), tmp_path)
        results = mark_problems(json.load(open(path))["results"])
        lost = [plane.get("problem") for peak in results for plane in peak["planes"]]
        assert all(lost)

    def test_only_the_planes_that_lost_the_peak_are_marked(self):
        planes = [{"plane": 0}, {"plane": 1, "center_x": 90.0}]
        marked = mark_problems([{**self.GOOD, "planes": planes}])[0]
        assert "problem" not in marked and "problem" not in marked["planes"][0]
        assert "outside" in marked["planes"][1]["problem"]
        assert "outside" in mark_problems([{**self.GOOD, "center_x": 90.0}])[0]["problem"]  # flat format


class TestSavedPeakTable:
    """The next fit can start from the saved peak table, so a lost position must not get there."""

    PICKED = {name: (x, y) for name, x, y in PEAKS}

    @pytest.fixture(params=[True, False], ids=["lost", "found"])
    def lost(self, request, monkeypatch):
        if request.param:  # Gaussian fits that start this narrow lose their peaks
            monkeypatch.setattr(fitting, "MIN_STARTING_WIDTH", 0.0)
        return request.param

    @pytest.fixture()
    def spectrum(self, spectrum_path, peaklist, tmp_path):
        db = service.SessionLocal()
        project = models.Project(name="P", local_directory_path=str(tmp_path), user_id=1)
        db.add(project)
        db.commit()
        spectrum = models.Spectrum(name="S", project_id=project.id, file_path=spectrum_path)
        db.add(spectrum)
        db.commit()
        yield SimpleNamespace(db=db, row=spectrum, planes=cluster_surfaces.read_planes(spectrum_path))
        db.close()

    def _check(self, spectrum, rows, name, lost):
        """Lost peaks keep the picked position; the others take the fitted one, as before."""
        assert len(rows) == len(PEAKS)
        for row in rows:
            x, y = self.PICKED[row[name]]
            found = spectrum.planes.uc_f2.f(row["X_PPM"], "ppm"), spectrum.planes.uc_f1.f(row["Y_PPM"], "ppm")
            assert found == pytest.approx((x, y), abs=1e-3 if lost else 0.1)
            assert lost or found != pytest.approx((x, y), abs=1e-3)

    def test_fit_of_one_cluster(self, spectrum, spectrum_path, peaklist, lost):
        result = service.fit_single_cluster(
            spectrum_path, peaklist, cluster_id=1, peaklist_format="sparky",
            x_radius_ppm=0.8, y_radius_ppm=3.0, lineshape="G",
        )
        assert all(bool(peak_problem(row)) == lost for row in result["fit_params"])
        spectrum.db.refresh(spectrum.row)
        saved = json.load(open(spectrum.row.peaktable_json_path))["peaks"]
        self._check(spectrum, saved, "ASS", lost)

    def test_full_fit(self, spectrum, spectrum_path, peaklist, lost):
        peaks = service.preview_clusters(
            spectrum_path, peaklist, peaklist_format="sparky", x_radius_ppm=0.8, y_radius_ppm=3.0
        )["peaks"]
        rows = service.fit_cluster_task(
            {"CLUSTID": peaks[0]["CLUSTID"], "peaks": peaks},
            {
                "spectrum_path": spectrum_path, "peaklist_path": peaklist, "peaklist_format": "sparky",
                "plane_numbers": list(range(SHAPE[0])), "config": {"fit_method": "leastsq"},
                "args": {"noise": 25 * NOISE, "noise_sigma": NOISE, "lineshape": "G", "dims": [0, 1, 2],
                         "to_fix": ["fraction", "sigma", "center"]},
            },
            0,
        )
        assert all(bool(peak_problem(row)) == lost for row in rows)
        # These rows of the first plane replace the saved peak table.
        self._check(spectrum, [row for row in rows if row["plane"] == 0], "assignment", lost)


class TestPlaneAxis:
    @staticmethod
    def _spectrum(**fields):
        base = dict(spectrum_uuid="abc", experiment_type=None, f3list_path=None, vclist_path=None,
                    vdlist_path=None, t_relax=None, delay=None)
        return SimpleNamespace(**{**base, **fields})

    def test_offsets_leave_the_first_planes_as_reference(self, tmp_path):
        path = tmp_path / "fq3list"
        path.write_text("bf ppm\n101\n101.5\n")
        axis = plane_axis(self._spectrum(experiment_type="CEST", f3list_path=str(path)), 3)
        assert axis == {"name": "Offset", "unit": "ppm", "values": [None, 101.0, 101.5]}

    def test_a_list_longer_than_the_planes_gives_no_values(self, tmp_path):
        path = tmp_path / "fq3list"
        path.write_text("101\n102\n103\n")
        assert plane_axis(self._spectrum(experiment_type="CEST", f3list_path=str(path)), 2)["values"] is None

    def test_cpmg_counts_become_frequencies(self, tmp_path):
        path = tmp_path / "vclist"
        path.write_text("0\n1\n4\n")
        axis = plane_axis(self._spectrum(experiment_type="CPMG", vclist_path=str(path), t_relax=0.04), 3)
        assert axis["values"] == [None, 25.0, 100.0]

    def test_relaxation_delays(self, tmp_path):
        path = tmp_path / "vdlist"
        path.write_text("10m\n0.5\n")
        axis = plane_axis(self._spectrum(experiment_type="T1", vdlist_path=str(path)), 2)
        assert axis["values"] == [0.01, 0.5]

    def test_no_list(self):
        assert plane_axis(self._spectrum(experiment_type="CEST"), 4)["values"] is None


class TestApi:
    @pytest.fixture()
    def api(self, spectrum_path, tmp_path):
        engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        session = sessionmaker(bind=engine)
        models.Base.metadata.create_all(bind=engine)

        def override():
            db = session()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[database.get_db] = override
        db = session()
        users = [
            models.User(email=f"{name}@test.com", full_name=name, is_active=True,
                        hashed_password=security.get_password_hash("password123"))
            for name in ("owner", "other")
        ]
        db.add_all(users)
        db.commit()
        project = models.Project(name="P", local_directory_path=str(tmp_path), user_id=users[0].id)
        db.add(project)
        db.commit()
        spectrum = models.Spectrum(name="S", project_id=project.id, file_path=spectrum_path, is_fitted=True,
                                   results_json_path=_save(_fit(spectrum_path), tmp_path))
        db.add(spectrum)
        db.commit()
        headers = {
            user.full_name: {"Authorization": f"Bearer {security.create_access_token({'sub': user.email})}"}
            for user in users
        }
        base = f"/api/projects/{project.project_uuid}/spectra/{spectrum.spectrum_uuid}/fitting/results"
        yield SimpleNamespace(client=TestClient(app), base=base, headers=headers, db=db, spectrum=spectrum)
        db.close()
        app.dependency_overrides.clear()

    def test_planes_and_surface(self, api):
        owner = api.headers["owner"]
        planes = api.client.get(f"{api.base}/planes", headers=owner)
        assert planes.status_code == 200, planes.text
        body = planes.json()
        assert body["n_planes"] == SHAPE[0] and body["message"] is None
        assert body["residuals"]["3"][0]["largest"]["plane"] == DISTORTED
        assert len(body["residuals"]["3"][1]["at_top"]) == SHAPE[0]
        assert body["noise_sigma"] == pytest.approx(NOISE, rel=0.1)

        surface = api.client.get(f"{api.base}/clusters/3/planes/{DISTORTED}", headers=owner).json()
        assert surface["plane"] == DISTORTED
        assert [peak["assignment"] for peak in surface["peaks"]] == ["10ALA", "17LEU"]
        assert len(surface["model"]) == len(surface["y_ppm"])
        assert len(surface["model"][0]) == len(surface["x_ppm"])

    def test_pdf_report_needs_only_the_saved_fit(self, api):
        """This spectrum has no peak list, and the form may be set for another format."""
        url = f"{api.base.removesuffix('/results')}/export-pdf"
        reply = api.client.post(url, headers=api.headers["owner"])
        assert reply.status_code == 200, reply.text
        assert reply.headers["content-type"] == "application/pdf" and reply.content.startswith(b"%PDF")
        assert reply.content.count(b"/Type /Page ") == 1  # one cluster
        assert api.client.post(url, headers=api.headers["other"]).status_code == 403
        api.spectrum.file_path = "/nonexistent/s.ft2"
        api.db.commit()
        assert api.client.post(url, headers=api.headers["owner"]).status_code == 409

    @pytest.mark.parametrize("method", ["nelder", "cobyla"])
    def test_algorithms_that_are_not_offered_are_refused(self, api, method):
        fitting = api.base.removesuffix("/results")
        for path in ("fit-cluster", "run"):
            reply = api.client.post(f"{fitting}/{path}", headers=api.headers["owner"],
                                    json={"cluster_id": 3, "fit_method": method})
            assert reply.status_code == 422, path

    def test_unknown_cluster_or_plane(self, api):
        for path in ("clusters/9/planes/0", "clusters/3/planes/5", "clusters/3/planes/-1"):
            assert api.client.get(f"{api.base}/{path}", headers=api.headers["owner"]).status_code == 404

    def test_results_say_which_peaks_were_lost(self, api):
        """In the saved fit and in the backup that replaces it."""
        owner = api.headers["owner"]
        path = api.spectrum.results_json_path
        good = api.client.get(api.base, headers=owner).json()["results"]
        assert not any("problem" in plane for peak in good for plane in peak["planes"])

        saved = json.load(open(path))
        saved["results"][0]["center_x"] = 1e6
        with open(path.replace(".json", "_bak.json"), "w") as f:
            json.dump(saved, f)
        restored = api.client.post(f"{api.base.removesuffix('/results')}/restore", headers=owner)
        for reply in (restored, api.client.get(api.base, headers=owner)):
            assert reply.status_code == 200, reply.text
            lost, kept = reply.json()["results"]
            assert all("outside" in plane["problem"] for plane in lost["planes"])
            assert not any("problem" in plane for plane in kept["planes"])
        assert "problem" not in open(path).read()

    def test_other_users_are_refused(self, api):
        for path in ("planes", "clusters/3/planes/0"):
            assert api.client.get(f"{api.base}/{path}", headers=api.headers["other"]).status_code == 403
            assert api.client.get(f"{api.base}/{path}").status_code == 401

    def test_planes_without_the_spectrum(self, api):
        api.spectrum.file_path = "/nowhere/test.ft2"
        api.db.commit()
        body = api.client.get(f"{api.base}/planes", headers=api.headers["owner"]).json()
        assert body["residuals"] == {} and "not found" in body["message"]
        reply = api.client.get(f"{api.base}/clusters/3/planes/0", headers=api.headers["owner"])
        assert reply.status_code == 409
