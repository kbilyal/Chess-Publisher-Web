"""Check the materialized public pages before the deploy step."""
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
import sys
from urllib.parse import urlsplit

from install import CONTACT_EMAIL, ICON, OLD_EMAIL, brand_page, account_manual


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.tags = []
        self.html = path.read_text(encoding="utf-8")
        self.feed(self.html)
        self.close()

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

    def values(self, name, key):
        return [attrs[key] for tag, attrs in self.tags if tag == name and key in attrs]


site = Path(sys.argv[1])
home = Page(site / "index.html")
contact = Page(site / "contact.html")
hrefs = home.values("a", "href")
assert "/app/" in hrefs and "/tournaments" in hrefs and "/contact" in hrefs
assert "macos-first" in home.values("html", "data-site-build")
assert home.values("h1", "id") == ["mac-title"]
assert [url for url in hrefs if url.endswith(".dmg")] == [
    "https://github.com/kbilyal/ChessPublisher/releases/download/"
    "macos-v1.3.0-b15/ChessPublisher-macOS-1.3.0-15.dmg"
]
assert "Apple Silicon" in home.html and "macOS 26 or later" in home.html
assert "Build 15" in home.html and "not been notarized" in home.html
assert any(url.endswith("15-SHA256.txt") for url in hrefs)
ids = Counter(attrs["id"] for _, attrs in home.tags if "id" in attrs)
assert all(count == 1 for count in ids.values())
assert all(url[1:] in ids for url in hrefs if url.startswith("#"))
assert {"macos", "chesspublisher-web", "installerDownload", "portableDownload",
        "checksumDownload", "releaseNotesContent", "lightbox", "club-affiliation"} <= ids.keys()
assert len(home.values("button", "data-lightbox-src")) == 4
assert "mailto:" + CONTACT_EMAIL in hrefs
assert "/app/" in contact.values("a", "href")
assert "Sign in to ChessPublisher" in contact.html
assert "Organizer Token" not in contact.html and "Organizer%20Token" not in contact.html

for file in sorted(site.glob("*.html")):
    page = Page(file)
    assert OLD_EMAIL not in page.html, file.name
    assert brand_page(page.html) == page.html, file.name
    if file.name == "user-manual.html":
        assert account_manual(page.html) == page.html
        assert "Organizer%20Token%20Request" not in page.html
        assert "Request an Organizer Token" not in page.html
        assert "/app/" in page.values("a", "href")
    for url in (*page.values("a", "href"), *page.values("link", "href"), *page.values("img", "src")):
        path = urlsplit(url).path
        if path in (ICON, "/marketing.css"):
            assert (site / path.lstrip("/")).stat().st_size > 0, url
    if file.name in {"index.html", "contact.html", "support.html", "tournaments.html", "user-manual.html"}:
        assert ICON in page.values("link", "href"), file.name
        assert any(url.startswith("/site-auth.js") for url in page.values("script", "src")), file.name

print("Mac homepage, release links, public branding, contact routing, and idempotence: PASS")
