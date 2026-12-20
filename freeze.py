"""Build the static site into build/ for GitHub Pages.

    python freeze.py

Every URL in the page is written relative (static/..., gh-data.json), so the build
works at https://kenzaathallah.cv/ and under a project path like /WebPortfolioFlask/.
"""
from pathlib import Path

from flask_frozen import Freezer

from app import BISINDO_DIR, app

BUILD_DIR = Path(__file__).resolve().parent / "build"
CNAME = "kenzaathallah.cv"

app.config.update(
    FREEZER_DESTINATION=str(BUILD_DIR),
    FREEZER_RELATIVE_URLS=True,      # url_for() -> "static/..." instead of "/static/..."
    FREEZER_REMOVE_EXTRA_FILES=True,  # start from a clean build/ each time
)
freezer = Freezer(app)


@freezer.register_generator
def bisindo_file():
    """The demo's own files (app.js, model.json, ...), so build/bisindo/ is complete."""
    for p in sorted(BISINDO_DIR.iterdir()):
        yield {"name": p.name}


def build() -> Path:
    freezer.freeze()
    (BUILD_DIR / "CNAME").write_text(CNAME + "\n")
    (BUILD_DIR / ".nojekyll").write_text("")  # serve files as-is, skip Jekyll
    return BUILD_DIR


if __name__ == "__main__":
    out = build()
    files = sorted(p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file())
    print(f"Built {len(files)} files into {out}")
    for f in files:
        print("  " + f)
