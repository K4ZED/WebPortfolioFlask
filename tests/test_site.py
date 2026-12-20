"""Tests for the Flask app and its static (GitHub Pages) build.

Run from the project root:  python -m pytest -q
No network: GitHub data is stubbed with a fresh in-memory cache.
"""
import os
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import app as app_module  # noqa: E402

GH_STUB = '{"total":{"lastYear":1},"contributions":[{"date":"2026-01-01","count":1,"level":1}]}'


@pytest.fixture(autouse=True)
def stub_github():
    app_module._gh_cache["data"] = GH_STUB
    app_module._gh_cache["ts"] = 10 ** 12  # always fresh, so no network call
    yield


@pytest.fixture()
def client():
    return app_module.app.test_client()


# ── Flask routes ──────────────────────────────────────────────────────────────
def test_home_renders(client):
    res = client.get("/")
    assert res.status_code == 200
    assert b"Kenza" in res.data


def test_gh_data_is_json(client):
    res = client.get("/gh-data.json")
    assert res.status_code == 200 and res.mimetype == "application/json"
    assert res.get_json()["contributions"]


def test_gh_data_falls_back_to_empty_payload(monkeypatch):
    app_module._gh_cache.update(data=None, ts=0)

    def boom(*a, **k):
        raise OSError("offline")

    monkeypatch.setattr(app_module.urllib.request, "urlopen", boom)
    assert app_module.fetch_gh_data() == app_module._GH_EMPTY


def test_chatbot_is_gone(client):
    assert client.post("/chat", json={"message": "halo"}).status_code == 404
    assert not (ROOT / "chatbot.py").exists()
    html = client.get("/").get_data(as_text=True)
    assert 'id="chat"' not in html and "Byte" not in html and "/chat" not in html


def test_meta_tags_use_new_domain(client):
    html = client.get("/").get_data(as_text=True)
    assert '<link rel="canonical" href="https://kenzaathallah.cv/"' in html
    assert '<meta property="og:url" content="https://kenzaathallah.cv/"' in html
    assert 'content="https://kenzaathallah.cv/static/img/Ken.png"' in html


def test_no_old_domain_anywhere_in_source():
    skip = {".git", ".venv", "build", "__pycache__", ".pytest_cache"}
    hits = []
    for p in ROOT.rglob("*"):
        if p.is_file() and not skip.intersection(p.relative_to(ROOT).parts) and p.suffix in {
                ".py", ".html", ".js", ".css", ".md", ".txt", ".yml", ".xml"}:
            if "portfolio-kazed" in p.read_text(errors="ignore") and p.name != "test_site.py":
                hits.append(str(p.relative_to(ROOT)))
    assert hits == []


def test_featured_projects_come_first(client):
    """The five case studies (main three, then the two newer ones) come before the full project list."""
    html = client.get("/").get_data(as_text=True)
    tabs = re.findall(r'data-feature="([a-z]+)"', html)
    assert tabs == ["layakin", "bisindo", "eko", "meong", "detak"]
    assert html.index('id="featured"') < html.index('id="ventures"')
    for name in tabs:  # every card link that opens a tab points at a tab that exists
        assert f'id="fp-{name}"' in html
    assert set(re.findall(r'data-feature-open="([a-z]+)"', html)) <= set(tabs)


def test_contact_headline_rotates_without_exposing_every_phrase(client):
    html = client.get("/").get_data(as_text=True)
    head = html[html.index('id="contactHeading"'):html.index("</h2>", html.index('id="contactHeading"'))]
    items = re.findall(r'<span class="rotator__item"( aria-hidden="true")?><span class="rotator__text">([^<]+)</span>', head)
    assert len(items) == 4
    assert items[0] == ("", "Got a workflow that should run itself?")  # the phrase that is read by default
    assert all(hidden for hidden, _ in items[1:])  # the rest are hidden from screen readers until shown
    assert "\u2014" not in head
    # the pause button stays hidden until the script knows the headline really moves (no dead control)
    assert re.search(r'<button class="rotator__toggle" id="rotatorToggle" type="button" hidden>', html)


def test_project_count_matches_cards(client):
    html = client.get("/").get_data(as_text=True)
    cards = html.count('class="venture__name"')
    assert f"{cards} / Projects" in html
    assert f'<dt>Projects built</dt><dd>{cards}</dd>' in html
    assert f'+{html.count("<li class=\"fade-up venture-extra\"")}</span>' in html


def test_bisindo_demo_is_served(client):
    page = client.get("/bisindo/")
    assert page.status_code == 200 and b"Penerjemah Abjad BISINDO" in page.data
    # the page loads its files by relative name, so each must be reachable under /bisindo/
    refs = set(re.findall(r'(?:src|href)="([a-z_]+\.(?:js|css))"', page.get_data(as_text=True)))
    assert {"app.js", "gaya.css"} <= refs
    for name in refs | {"model.json", "hand_landmarker.task", "fitur.js", "model.js"}:
        assert client.get(f"/bisindo/{name}").status_code == 200, name
    assert client.get("/bisindo/../app.py").status_code == 404
    assert client.get("/bisindo/nope.js").status_code == 404


def test_bisindo_panel_links_to_the_demo(client):
    html = client.get("/").get_data(as_text=True)
    panel = html[html.index('id="fp-bisindo"'):html.index('id="fp-eko"')]
    assert 'href="/bisindo/"' in panel and "coming soon" not in panel.lower()


def test_cv_old_names_hold_the_latest_cv():
    cv = ROOT / "static" / "cv"
    assert (cv / "CV_Kenza_ENG.pdf").read_bytes() == (cv / "CV-Kenza-Athallah-Nandana-Wijaya.pdf").read_bytes()
    assert (cv / "CV_Kenza_ID.pdf").read_bytes() == (cv / "CV-Kenza-Athallah-Nandana-Wijaya-ID.pdf").read_bytes()


def test_github_pages_workflow_is_gone():
    assert not (ROOT / ".github").exists()


def test_robots_and_sitemap(client):
    assert "Sitemap: https://kenzaathallah.cv/sitemap.xml" in client.get("/robots.txt").get_data(as_text=True)
    assert "<loc>https://kenzaathallah.cv/</loc>" in client.get("/sitemap.xml").get_data(as_text=True)


# ── Static build ──────────────────────────────────────────────────────────────
class _Refs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs = []

    def handle_starttag(self, tag, attrs):
        for k, v in attrs:
            if k in ("href", "src", "data-src", "data-logo") and v:
                self.refs.append(v)


@pytest.fixture(scope="module")
def build_dir(tmp_path_factory):
    import freeze
    out = tmp_path_factory.mktemp("build")
    app_module._gh_cache.update(data=GH_STUB, ts=10 ** 12)
    freeze.BUILD_DIR = out
    freeze.app.config["FREEZER_DESTINATION"] = str(out)
    freeze.build()
    return out


def test_build_has_expected_files(build_dir):
    for f in ("index.html", "gh-data.json", "robots.txt", "sitemap.xml", ".nojekyll",
              "static/cv/CV-Kenza-Athallah-Nandana-Wijaya.pdf", "static/cv/CV-Kenza-Athallah-Nandana-Wijaya-ID.pdf",
              "static/img/Ken.png", "bisindo/index.html", "bisindo/model.json", "bisindo/app.js"):
        assert (build_dir / f).is_file(), f
    assert (build_dir / "CNAME").read_text().strip() == "kenzaathallah.cv"


def test_build_links_are_relative_and_resolve(build_dir):
    html = (build_dir / "index.html").read_text()
    parser = _Refs()
    parser.feed(html)
    local = [r for r in parser.refs if not urlsplit(r).scheme and not r.startswith(("#", "mailto:", "//"))]
    assert local, "expected local asset references"
    for ref in local:
        assert not ref.startswith("/"), f"absolute path breaks under a /repo/ path: {ref}"
        target = build_dir / unquote(urlsplit(ref).path)
        if target.is_dir():  # a folder link such as bisindo/ opens its index.html
            target = target / "index.html"
        assert target.is_file(), f"missing file for {ref}"
    # the JS fetch for the calendar is relative too
    assert re.search(r'fetch\("gh-data\.json"\)', html)
