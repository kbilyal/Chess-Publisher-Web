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
    html = re.sub(r'(?P<prefix>href=["\x27])https://github\.com/kbilyal/ChessPublisher/releases/download/v1\.06\.00/[^"\x27]+', r'\g<prefix>/download', html)
    html = html.replace("https://github.com/kbilyal/ChessPublisher/issues/3", "https://github.com/kbilyal/ChessPublisher-Releases/issues/1")
    page.write_text(html, encoding="utf-8")

(site / "pre-fide-r12.js").write_text("/* Retired legacy release selector. */\n", encoding="utf-8")
# Preserve a navigable historical URL without advertising an obsolete release.
retired = site / "news-release-1.06.00.html"
html = retired.read_text(encoding="utf-8")
html = re.sub(r"<title>.*?</title>", "<title>ChessPublisher — current releases</title>", html, count=1, flags=re.S)
html, changed = re.subn(r"(<main\b[^>]*>).*?(</main>)", lambda m: m.group(1) + "<section class='cp-width cp-section'><h1>ChessPublisher current releases</h1><p>This historical release has been retired. ChessPublisher for macOS is our flagship application; Web and Tournament Hub remain available.</p><p><a href='/download'>Download for macOS</a> · <a href='/app/'>ChessPublisher Web</a> · <a href='/tournaments'>Tournament Hub</a></p></section>" + m.group(2), html, count=1, flags=re.S)
assert changed == 1, "Retired release page markup changed"
assert "Download 1.06.00 for Windows" not in html
retired.write_text(html, encoding="utf-8")
support = site / "support.html"
html = support.read_text(encoding="utf-8").replace("Support the open-source project", "Support ChessPublisher").replace("Chess-Publisher is free and open-source under the MIT License.", "ChessPublisher is free to use.").replace("Chess-Publisher remains free and open-source.", "ChessPublisher remains free to use.").replace("Free to use", "Free to use").replace("Open source", "Active development").replace("https://github.com/kbilyal/ChessPublisher/issues", "https://github.com/kbilyal/ChessPublisher-Releases/issues")
support.write_text(html, encoding="utf-8")
home = (site / "download.html").read_text(encoding="utf-8")
assert "/releases/download/v1.06.00/" not in home
assert "pre-fide-r12.js" not in home
assert "Windows downloads" not in home and "Windows screenshots" not in home
assert "/releases/download/macos-" in home
