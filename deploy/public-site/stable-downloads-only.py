"""Retire legacy Windows binary links; keep Mac releases and Web links public."""
from pathlib import Path
import re
import sys

site = Path(sys.argv[1])
# Old Windows packages are retained privately, not promoted or republished.
# Keep historical public news and manuals reachable; direct retired-download
# hyperlinks lead to the clearly labelled legacy information section.
for page in site.glob("*.html"):
    html = page.read_text(encoding="utf-8")
    html = re.sub(r'\s*<script\b[^>]*\bsrc=["\x27]/?pre-fide-r12\.js(?:\?[^"\x27]*)?["\x27][^>]*>\s*</script>', "", html)
    html = re.sub(r'(?P<prefix>href=["\x27])https://github\.com/kbilyal/ChessPublisher/releases/download/v1\.06\.00/[^"\x27]+', r'\g<prefix>/#download', html)
    html = html.replace("https://github.com/kbilyal/ChessPublisher/issues/3", "https://github.com/kbilyal/ChessPublisher-Releases/issues/1")
    page.write_text(html, encoding="utf-8")

(site / "pre-fide-r12.js").write_text("/* Retired legacy release selector. */\n", encoding="utf-8")
home = (site / "index.html").read_text(encoding="utf-8")
assert "/releases/download/v1.06.00/" not in home
assert "pre-fide-r12.js" not in home
assert "no longer distributed" in home
assert "/releases/download/macos-" in home
