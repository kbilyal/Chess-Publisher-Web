"""Add an idempotent, public Apple Silicon macOS download and status section to the homepage."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

RELEASE_CENTER = "https://github.com/kbilyal/ChessPublisher/blob/main/macOS/README.md"
RELEASE_URL = "https://github.com/kbilyal/ChessPublisher/releases/tag/macos-v1.3.0-b14"
DMG_URL = "https://github.com/kbilyal/ChessPublisher/releases/download/macos-v1.3.0-b14/ChessPublisher-macOS-1.3.0-14.dmg"
SHA_URL = "https://github.com/kbilyal/ChessPublisher/releases/download/macos-v1.3.0-b14/ChessPublisher-macOS-1.3.0-14-SHA256.txt"
SHA256 = "9873c817beb1bda323747339fed30a02ca8bcba0b7a2e0693e46fc4e8b4d9306"
FEEDBACK = "https://github.com/kbilyal/ChessPublisher/issues/3"
TITLE = "ChessPublisher | Chess Tournament Software for Web and macOS"
DESCRIPTION = (
    "Download ChessPublisher 1.3.0 (Build 14) preview for native macOS on Apple Silicon (ARM64), "
    "or manage tournaments in ChessPublisher Web and Windows."
)
CSS = """<style id="macos-focus-styles">
  .macos-hero-note { margin: 20px 0 0; color: #172f50; font-size: 15px; line-height: 1.6; }
  .macos-hero-note a { color: #1452aa; font-weight: 750; text-decoration: underline; text-underline-offset: 3px; }
  .macos-focus { background: #0c203a; color: #f3f8ff; padding: 64px 0; scroll-margin-top: 90px; }
  .macos-focus-grid { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); align-items: center; gap: clamp(24px, 5vw, 72px); }
  .macos-focus-label { font-size: 13px; font-weight: 750; color: #9dcaff; letter-spacing: .075em; text-transform: uppercase; margin: 0 0 12px; }
  .macos-focus h2 { font-size: clamp(29px, 4vw, 44px); font-weight: 800; line-height: 1.13; color: #fff; margin: 0 0 16px; }
  .macos-focus p { color: #c9daed; font-size: 16px; line-height: 1.65; }
  .macos-focus-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-top: 24px; }
  .macos-focus-actions a { max-width: 100%; }
  .macos-focus-secondary { color: #bcdaff; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
  .macos-focus-card { background: #132d4b; border: 1px solid #3b5674; border-radius: 18px; padding: clamp(18px, 3vw, 30px); }
  .macos-focus-card h3 { font-size: 20px; margin: 0 0 15px; color: #fff; }
  .macos-focus-card dl { margin: 0; }
  .macos-focus-card dl div { border-top: 1px solid #3b5674; padding: 12px 0; }
  .macos-focus-card dt { color: #afc8e4; font-size: 13px; font-weight: 650; }
  .macos-focus-card dd { color: #fff; margin: 4px 0 0; font-size: 16px; font-weight: 700; }
  .macos-focus-card p { margin: 12px 0 0; font-size: 14px; }
  .macos-focus-sha { display: block; margin-top: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; line-height: 1.45; color: #dbeaff; overflow-wrap: anywhere; }
  @media (max-width: 760px) {
    .macos-focus { padding: 40px 0; }
    .macos-focus-grid { grid-template-columns: minmax(0, 1fr); }
    .macos-focus-actions { align-items: flex-start; }
  }
</style>"""
SECTION = f"""<section class="macos-focus" id="macos" aria-labelledby="macos-focus-title">
<div class="shell macos-focus-grid">
<div>
<p class="macos-focus-label">First Apple Silicon preview release</p>
<h2 id="macos-focus-title">ChessPublisher for macOS.<br/>Built natively for Apple Silicon.</h2>
<p>Download the first preview installer of our native Swift application for M-series Macs, featuring ChessPublisher Online Hub publishing, DGT PGN skeleton preparation, fixed board assignments, special prizes, and bundled Gacrux and BBP engines.</p>
<div class="macos-focus-actions">
<a class="button button-primary" href="{DMG_URL}">Download macOS DMG (v1.3.0)</a>
<a class="macos-focus-secondary" href="{SHA_URL}">SHA-256 Checksum</a>
<a class="macos-focus-secondary" href="{RELEASE_CENTER}">macOS release center</a>
<a class="macos-focus-secondary" href="{FEEDBACK}">Share arbiter feedback</a>
</div>
</div>
<aside class="macos-focus-card" aria-labelledby="macos-status-title">
<h3 id="macos-status-title">Mac preview release</h3>
<dl>
<div><dt>Version</dt><dd>1.3.0 (Build 14)</dd></div>
<div><dt>Architecture</dt><dd>Apple Silicon (ARM64)</dd></div>
<div><dt>Target system</dt><dd>macOS 26 or later</dd></div>
<div><dt>Download size</dt><dd>51.6 MiB (54,114,582 bytes)</dd></div>
<div><dt>Signing</dt><dd>Ad-hoc signed preview (not notarized)</dd></div>
</dl>
<p>SHA-256:<code class="macos-focus-sha">{SHA256}</code></p>
<p>Drag ChessPublisher.app to Applications. Because this preview is not notarized yet, right-click it and choose <strong>Open</strong> (or use System Settings → Privacy &amp; Security → Open Anyway). <a class="macos-focus-secondary" href="{RELEASE_URL}">Release notes</a>. No FIDE endorsement is claimed.</p>
</aside>
</div>
</section>"""
NOTE = '<p class="macos-hero-note" id="macos-hero-note"><strong>New Apple Silicon preview:</strong> ChessPublisher for macOS 1.3.0 (Build 14) is now available. <a href="#macos">Download the DMG</a>.</p>'
NAV = '<a data-macos-entry="nav" href="#macos">macOS</a>'
FOOTER = '<a data-macos-entry="footer" href="#macos">macOS Download</a>'
CLUB_NOTE = '<p id="club-affiliation">ChessPublisher is a free and open-source project of Chess Club Krumovgrad (SHAHMATEN CLUB KRUMOVGRAD), a nonprofit association registered in Bulgaria (UIC 207571765), based in Krumovgrad, Bulgaria.</p>'


def once(html, old, new, label):
    if html.count(old) != 1:
        raise ValueError(f"Expected one {label}; found {html.count(old)}")
    return html.replace(old, new, 1)


def metadata(html, attr, value, replacement):
    # Attribute order can differ between revisions of the existing site.
    pattern = rf'<meta\b(?=[^>]*\b{attr}=["\']{re.escape(value)}["\'])[^>]*>'
    tag = f'<meta {attr}="{value}" content="{replacement}"/>'
    html, count = re.subn(pattern, lambda _: tag, html, flags=re.I)
    if count != 1:
        raise ValueError(f"Expected one {attr}={value} metadata tag; found {count}")
    return html


def patch_club_attribution(html):
    # Keep the association visible in the existing homepage footer on every deployment.
    html = re.sub(r'<p id="club-affiliation">.*?</p>', "", html, flags=re.S)
    anchor = r'(<div\b(?=[^>]*\bclass=["\']footer-about["\'])[^>]*>.*?</p>)(\s*</div>)'
    html, count = re.subn(anchor, lambda match: match.group(1) + CLUB_NOTE + match.group(2), html, flags=re.S)
    if count != 1 or html.count('id="club-affiliation"') != 1:
        raise ValueError("Missing or duplicated club attribution")
    return html


def patch(html):
    html = re.sub(r'<style id="macos-focus-styles">.*?</style>\s*', "", html, flags=re.S)
    html = re.sub(r'<section class="macos-focus" id="macos".*?</section>\s*', "", html, flags=re.S)
    html = re.sub(r'<p class="macos-hero-note" id="macos-hero-note">.*?</p>\s*', "", html, flags=re.S)
    html = html.replace(NAV, "")
    html = re.sub(r'<a data-macos-entry="footer"[^>]*>.*?</a>', "", html, flags=re.S)

    html, count = re.subn(r'<title>.*?</title>', f"<title>{TITLE}</title>", html, count=1, flags=re.S)
    if count != 1:
        raise ValueError("Missing document title")
    for attr, key, value in (
        ("name", "description", DESCRIPTION),
        ("property", "og:title", TITLE),
        ("property", "og:description", DESCRIPTION),
        ("name", "twitter:title", TITLE),
        ("name", "twitter:description", DESCRIPTION),
    ):
        html = metadata(html, attr, key, value)
    html = once(html, "</head>", CSS + "\n</head>", "head closing tag")

    nav_pattern = r'<nav\b(?=[^>]*\bid="site-nav")[^>]*>'
    html, count = re.subn(nav_pattern, lambda match: match.group(0) + NAV, html, count=1)
    if count != 1:
        raise ValueError("Missing main navigation")
    hero_end = '<p class="portal-sign-in">Now with Google Sign-In</p>'
    if hero_end in html:
        html = once(html, hero_end, hero_end + "\n" + NOTE, "Web portal sign-in note")
    else:
        # Legacy homepage fallback; main announcement remains above features.
        html = once(html, '<section class="section" id="chesspublisher-web"', NOTE + "\n" + '<section class="section" id="chesspublisher-web"', "Web section")
    update = re.search(r'<section\b(?=[^>]*\bid="chesspublisher-web")[^>]*>', html)
    if not update:
        raise ValueError("Missing existing ChessPublisher Web section")
    html = html[:update.start()] + SECTION + "\n" + html[update.start():]
    footer = '<a href="#download">Windows Download</a>'
    if html.count(footer) >= 1:
        pos = html.rfind(footer)
        html = html[:pos] + FOOTER + html[pos:]
    else:
        raise ValueError("Missing existing footer download link")
    html = html.replace(
        "Open-source chess tournament management for the web and Windows.",
        "Chess tournament management on the web, Windows, and native macOS for Apple Silicon.",
    )
    html = html.replace(
        "Chess tournament management on the web and Windows, with native macOS for Apple Silicon in development.",
        "Chess tournament management on the web, Windows, and native macOS for Apple Silicon.",
    )
    for marker in ('id="macos"', 'id="macos-hero-note"', 'id="macos-focus-styles"', 'data-macos-entry="nav"', 'data-macos-entry="footer"'):
        if html.count(marker) != 1:
            raise ValueError(f"Expected one Mac entry: {marker}")
    return patch_club_attribution(html)


class HomepageGate(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ids = []
        self.hrefs = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if "id" in values:
            self.ids.append(values["id"])
        if tag == "a" and "href" in values:
            self.hrefs.append(values["href"])


def validate(before, after):
    old, new = HomepageGate(), HomepageGate()
    old.feed(before)
    new.feed(after)
    for id_ in ("chesspublisher-web", "installerDownload", "portableDownload", "releaseNotesContent"):
        if old.ids.count(id_) != 1 or new.ids.count(id_) != 1:
            raise ValueError(f"Missing or duplicated existing element {id_}")
    for url in ("/app/", "/tournaments", "#download", DMG_URL, SHA_URL, RELEASE_URL, RELEASE_CENTER, FEEDBACK):
        if url not in new.hrefs:
            raise ValueError(f"Missing required link: {url}")
    for url in old.hrefs:
        if url not in new.hrefs:
            raise ValueError(f"Existing link lost: {url}")
    for token in ("Apple Silicon (ARM64)", "macOS 26 or later", "1.3.0", "ChessPublisher-macOS-1.3.0-14.dmg", "not notarized", SHA256):
        if token not in after:
            raise ValueError(f"Missing accurate release token: {token}")
    if new.ids.count("club-affiliation") != 1 or CLUB_NOTE not in after:
        raise ValueError("Missing official club attribution")
    if patch(after) != after:
        raise ValueError("Mac download patch is not idempotent")


if __name__ == "__main__":
    page = Path(sys.argv[1])
    before = page.read_text(encoding="utf-8")
    after = patch(before)
    validate(before, after)
    page.write_text(after, encoding="utf-8")
    print("macOS Apple Silicon homepage download, link preservation and idempotence: PASS")
