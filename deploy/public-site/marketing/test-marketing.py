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
manual = Page(site / "user-manual.html")
macos_manual = Page(site / "macos-user-manual.html")
hrefs = home.values("a", "href")
assert "/app/" in hrefs and "/tournaments" in hrefs and "/contact" in hrefs
assert "/user-manual.html" in hrefs and "/macos-user-manual.html" in hrefs
assert "macos-first" in home.values("html", "data-site-build")
assert home.values("h1", "id") == ["mac-title"]
assert "macOS, Web, and Tournament Hub" in home.html
assert "Chess-Publisher for Web" in home.html
assert "Hub &amp; Chess-Results" in manual.html and "Publish to Hub" in manual.html
assert "Run the tournament." in home.html and "Share every result." in home.html
assert "Chess-Publisher for Web" in contact.html
assert "Chess-Publisher for Web" in manual.html
assert "Chess-Publisher for Web" in macos_manual.html
for page_name, page_obj in (
    ("index.html", home),
    ("contact.html", contact),
    ("user-manual.html", manual),
    ("macos-user-manual.html", macos_manual),
):
    assert "web portal" not in page_obj.html.lower(), f"Unexpected 'Web Portal' in {page_name}"
    assert "__CF$cv$params" not in page_obj.html, f"Stale Cloudflare challenge script in {page_name}"
assert [url for url in hrefs if url.endswith(".dmg")] == [
    "https://github.com/kbilyal/ChessPublisher-Releases/releases/download/"
    "macos-v1.3.6-b24/ChessPublisher-macOS-1.3.6-24.dmg"
]
assert "Apple Silicon" in home.html and "macOS 26 or later" in home.html
assert "Build 24" in home.html and "not been notarized" in home.html
assert any(url.endswith("24-SHA256.txt") for url in hrefs)
assert "06aaff972f64734bda9bc1ded79954b0fb898f0ec65776c117ab96a32ff86608" in macos_manual.html
assert "1.3.6 (Build 24)" in manual.html and "1.3.6 (Build 24)" in macos_manual.html
for asset in (".dmg", "-SHA256.txt"):
    url = "https://github.com/kbilyal/ChessPublisher-Releases/releases/download/macos-v1.3.6-b24/ChessPublisher-macOS-1.3.6-24" + asset
    assert url in hrefs and url in macos_manual.values("a", "href")
assert "https://github.com/kbilyal/ChessPublisher-Releases/releases/tag/macos-v1.3.6-b24" in hrefs
for page in (home, macos_manual):
    assert "50.2 MiB" in page.html
    assert "macos-v1.3.5-b21" not in page.html
ids = Counter(attrs["id"] for _, attrs in home.tags if "id" in attrs)
assert all(count == 1 for count in ids.values())
assert all(url[1:] in ids for url in hrefs if url.startswith("#"))
assert {"macos", "chesspublisher-macos", "chesspublisher-web", "download",
        "releaseNotesContent", "club-affiliation"} <= ids.keys()
assert not home.values("button", "data-lightbox-src")
assert not any("/releases/download/v1.06.00/" in url for url in hrefs)
assert "https://github.com/kbilyal/ChessPublisher-Releases/issues/1" in hrefs
assert "Windows downloads" not in home.html and "Windows screenshots" not in home.html
assert "mailto:" + CONTACT_EMAIL in hrefs
assert "/app/" in contact.values("a", "href")
assert "Sign in to ChessPublisher" in contact.html
assert "Organizer Token" not in contact.html and "Organizer%20Token" not in contact.html

for manual_name, manual_page, required_ids, cross_link in (
    (
        "user-manual.html",
        manual,
        {
            "about", "install", "interface", "tournament", "players", "pairings",
            "standings", "schedule", "regulations", "chessresults", "hub-access",
            "hub-publish", "hub-public", "dgt", "export", "backup",
            "tournament-day", "troubleshooting", "contact-support",
        },
        "/macos-user-manual.html",
    ),
    (
        "macos-user-manual.html",
        macos_manual,
        {
            "macos-overview", "macos-install", "macos-setup", "macos-fide",
            "macos-players", "macos-participation", "macos-pairings",
            "macos-results", "macos-standings", "macos-schedule-export",
            "macos-dgt", "macos-publishing", "macos-backups",
            "macos-scenarios", "macos-shortcuts", "macos-troubleshooting",
        },
        "/user-manual.html",
    ),
):
    m_ids = Counter(attrs["id"] for _, attrs in manual_page.tags if "id" in attrs)
    assert all(count == 1 for count in m_ids.values()), manual_name
    m_hrefs = manual_page.values("a", "href")
    assert all(url[1:] in m_ids for url in m_hrefs if url.startswith("#")), manual_name
    assert required_ids <= m_ids.keys(), manual_name
    assert cross_link in m_hrefs, manual_name
    assert "/app/" in m_hrefs, manual_name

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
    if file.name in {"index.html", "contact.html", "support.html", "tournaments.html", "user-manual.html", "macos-user-manual.html"}:
        assert ICON in page.values("link", "href"), file.name
        assert any(url.startswith("/site-auth.js") for url in page.values("script", "src")), file.name

print("Mac homepage, release links, public branding, contact routing, and idempotence: PASS")
