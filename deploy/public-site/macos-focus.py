"""Add an idempotent, public Apple Silicon development announcement to the homepage."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

RELEASE_CENTER = "https://github.com/kbilyal/ChessPublisher/blob/main/macOS/README.md"
FEEDBACK = "https://github.com/kbilyal/ChessPublisher/issues/3"
TITLE = "ChessPublisher | Chess Tournament Software for Web and macOS"
DESCRIPTION = (
    "ChessPublisher is focusing on native macOS for Apple Silicon (ARM64). "
    "Manage tournaments in ChessPublisher Web today and follow Mac development and release updates."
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
  .macos-focus-card dl div { border-top: 1px solid #3b5674; padding: 13px 0; }
  .macos-focus-card dt { color: #afc8e4; font-size: 13px; font-weight: 650; }
  .macos-focus-card dd { color: #fff; margin: 4px 0 0; font-size: 16px; font-weight: 700; }
  .macos-focus-card p { margin: 12px 0 0; font-size: 14px; }
  @media (max-width: 760px) {
    .macos-focus { padding: 40px 0; }
    .macos-focus-grid { grid-template-columns: minmax(0, 1fr); }
    .macos-focus-actions { align-items: flex-start; }
  }
</style>"""
SECTION = f"""<section class="macos-focus" id="macos" aria-labelledby="macos-focus-title">
<div class="shell macos-focus-grid">
<div>
<p class="macos-focus-label">Our primary desktop development focus</p>
<h2 id="macos-focus-title">ChessPublisher for macOS.<br/>Built natively for Apple Silicon.</h2>
<p>We are investing heavily in a native Swift application for Mac computers with M-series chips. Our objective is a reliable, uncluttered tournament workspace designed around the real needs of arbiters: player registration, pairings, results, standings, reports and rating workflows.</p>
<div class="macos-focus-actions">
<a class="button button-primary" href="{RELEASE_CENTER}">macOS release center</a>
<a class="macos-focus-secondary" href="{FEEDBACK}">Share arbiter feedback</a>
</div>
</div>
<aside class="macos-focus-card" aria-labelledby="macos-status-title">
<h3 id="macos-status-title">Mac release status</h3>
<dl>
<div><dt>Architecture</dt><dd>Apple Silicon (ARM64)</dd></div>
<div><dt>Target system</dt><dd>macOS 26 or later</dd></div>
<div><dt>Availability</dt><dd>In active development and testing</dd></div>
</dl>
<p>A public DMG is not yet available. We will publish release and installation details here when the first verified installer is ready. No FIDE endorsement is claimed.</p>
</aside>
</div>
</section>"""
NOTE = '<p class="macos-hero-note" id="macos-hero-note"><strong>Our main desktop development focus:</strong> native macOS on Apple Silicon. <a href="#macos">Explore the Mac project</a>.</p>'
NAV = '<a data-macos-entry="nav" href="#macos">macOS</a>'
FOOTER = '<a data-macos-entry="footer" href="#macos">macOS development</a>'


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


def patch(html):
    html = re.sub(r'<style id="macos-focus-styles">.*?</style>\s*', "", html, flags=re.S)
    html = re.sub(r'<section class="macos-focus" id="macos".*?</section>\s*', "", html, flags=re.S)
    html = re.sub(r'<p class="macos-hero-note" id="macos-hero-note">.*?</p>\s*', "", html, flags=re.S)
    html = html.replace(NAV, "").replace(FOOTER, "")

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
        "Chess tournament management on the web and Windows, with native macOS for Apple Silicon in development.",
    )
    for marker in ('id="macos"', 'id="macos-hero-note"', 'id="macos-focus-styles"', 'data-macos-entry="nav"', 'data-macos-entry="footer"'):
        if html.count(marker) != 1:
            raise ValueError(f"Expected one Mac entry: {marker}")
    return html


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
    for url in ("/app/", "/tournaments", "#download", RELEASE_CENTER, FEEDBACK):
        if url not in new.hrefs:
            raise ValueError(f"Missing required link: {url}")
    for url in old.hrefs:
        if url not in new.hrefs:
            raise ValueError(f"Existing link lost: {url}")
    if not all(token in after for token in ("Apple Silicon (ARM64)", "macOS 26 or later", "A public DMG is not yet available")):
        raise ValueError("Missing accurate platform or release status")
    if patch(after) != after:
        raise ValueError("Mac announcement patch is not idempotent")


if __name__ == "__main__":
    page = Path(sys.argv[1])
    before = page.read_text(encoding="utf-8")
    after = patch(before)
    validate(before, after)
    page.write_text(after, encoding="utf-8")
    print("macOS Apple Silicon homepage focus, link preservation and idempotence: PASS")
