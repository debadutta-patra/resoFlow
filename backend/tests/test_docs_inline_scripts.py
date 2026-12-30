"""The in-app documentation has only scripts that the web server's policy allows."""

import importlib.util
import re
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "docs" / "externalize_scripts.py"


@pytest.fixture
def module():
    spec = importlib.util.spec_from_file_location("externalize_scripts", SCRIPT)
    loaded = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loaded)
    return loaded


def _site(tmp_path: Path, body: str) -> Path:
    (tmp_path / "assets" / "javascripts").mkdir(parents=True)
    page = tmp_path / "a" / "b" / "index.html"
    page.parent.mkdir(parents=True)
    page.write_text(body, encoding="utf-8")
    return page


def test_inline_scripts_become_files_in_the_same_order(module, tmp_path):
    settings = '<script id="__config" type="application/json">{"a":1}</script>'
    theme = '<script src="../../assets/javascripts/bundle.12.min.js"></script>'
    page = _site(tmp_path, f"<script>first()</script><p>x</p><script>second()</script>{settings}{theme}")

    assert module.externalize(tmp_path) == 1

    html = page.read_text(encoding="utf-8")
    assert "<script>" not in html
    assert settings in html and theme in html
    files = re.findall(r'src="([^"]*inline\.[^"]*)"', html)
    assert [(page.parent / f).read_text(encoding="utf-8") for f in files] == ["first()", "second()"]
    assert module.externalize(tmp_path) == 0


def test_a_page_without_the_theme_script_stops_the_build(module, tmp_path):
    _site(tmp_path, "<script>first()</script>")
    with pytest.raises(SystemExit):
        module.externalize(tmp_path)


def test_the_web_image_runs_it_after_the_site_build():
    text = (ROOT / "containers" / "Containerfile.web").read_text(encoding="utf-8")
    assert -1 < text.index("zensical build") < text.index("python scripts/docs/externalize_scripts.py site")


def test_the_docs_load_no_script_from_another_site():
    """The policy blocks those too, and the app must work without a network."""
    scripts = tomllib.loads((ROOT / "zensical.toml").read_text(encoding="utf-8"))["project"]["extra_javascript"]
    assert scripts
    for script in scripts:
        assert (ROOT / "docs" / script).is_file(), script
