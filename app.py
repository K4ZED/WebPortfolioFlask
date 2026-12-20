"""Portfolio site. Runs as a Flask app (deployed on Vercel).

    python app.py      # dev server on http://localhost:5000
    python freeze.py   # optional: writes a static copy of the site to build/
"""
import json
import os
import time
import urllib.request
from datetime import datetime
from pathlib import Path

from flask import Flask, Response, render_template, send_from_directory

app = Flask(__name__)

SITE_URL = "https://kenzaathallah.cv"  # no trailing slash
# Temporary home of the BISINDO demo (a self-contained page). To take it offline: delete this
# folder, the two bisindo routes below, the link in the BISINDO panel of templates/index.html
# and its generator in freeze.py.
BISINDO_DIR = Path(app.static_folder) / "bisindo"
GH_USER = "K4ZED"
_gh_cache = {"data": None, "ts": 0.0}
_GH_TTL = 1800  # 30 min
_GH_EMPTY = '{"total":{},"contributions":[]}'


@app.route("/")
def home():
    return render_template("index.html", name="Kazed", full_name="Kenza Athallah Nandana Wijaya",
                           year=datetime.now().year, site_url=SITE_URL)


@app.route("/bisindo/")
def bisindo():
    return send_from_directory(BISINDO_DIR, "index.html")


@app.route("/bisindo/<path:name>")
def bisindo_file(name):
    # The demo's page refers to its files by relative name (app.js, model.json), so they
    # have to be reachable under /bisindo/ as well.
    return send_from_directory(BISINDO_DIR, name)


def fetch_gh_data() -> str:
    """GitHub contribution data (date/count/level per day) as a JSON string, cached in memory.

    On failure it returns the last good copy, else an empty payload the page can handle.
    """
    now = time.time()
    if _gh_cache["data"] and now - _gh_cache["ts"] < _GH_TTL:
        return _gh_cache["data"]
    try:
        req = urllib.request.Request(
            f"https://github-contributions-api.jogruber.de/v4/{GH_USER}?y=last",
            headers={"User-Agent": "Mozilla/5.0"},
        )
        with urllib.request.urlopen(req, timeout=10) as r:
            data = r.read().decode("utf-8")
        json.loads(data)  # only cache valid JSON
        _gh_cache["data"], _gh_cache["ts"] = data, now
        return data
    except Exception:
        return _gh_cache["data"] or _GH_EMPTY


@app.route("/gh-data.json")
def gh_data():
    """Rendering happens client-side so the calendar can follow the dark/light theme.

    In the static build this becomes a snapshot file, refreshed on every deploy.
    """
    return Response(fetch_gh_data(), mimetype="application/json")


@app.route("/robots.txt")
def robots():
    return Response(f"User-agent: *\nAllow: /\n\nSitemap: {SITE_URL}/sitemap.xml\n", mimetype="text/plain")


@app.route("/sitemap.xml")
def sitemap():
    today = datetime.now().strftime("%Y-%m-%d")
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
           f"  <url><loc>{SITE_URL}/</loc><lastmod>{today}</lastmod></url>\n"
           "</urlset>\n")
    return Response(xml, mimetype="application/xml")


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=False)
