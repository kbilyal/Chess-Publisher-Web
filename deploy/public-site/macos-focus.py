"""Add an idempotent, public Apple Silicon macOS download section and Tournament Hub header entry to the homepage."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

RELEASE_CENTER = "https://github.com/kbilyal/ChessPublisher/blob/main/macOS/README.md"
RELEASE_URL = "https://github.com/kbilyal/ChessPublisher/releases/tag/macos-v1.3.5-b21"
DMG_URL = "https://github.com/kbilyal/ChessPublisher/releases/download/macos-v1.3.5-b21/ChessPublisher-macOS-1.3.5-21.dmg"
SHA_URL = "https://github.com/kbilyal/ChessPublisher/releases/download/macos-v1.3.5-b21/ChessPublisher-macOS-1.3.5-21-SHA256.txt"
SHA256 = "79462b234ba820ea4fbc8fa643dae3b3b6fd3838e1bcc1046c9b666779bc1184"
FEEDBACK = "https://github.com/kbilyal/ChessPublisher/issues/3"
TITLE = "ChessPublisher | Chess Tournament Software for Web, Hub and macOS"
DESCRIPTION = (
    "Download ChessPublisher 1.3.5 (Build 21) preview for native macOS on Apple Silicon (ARM64), "
    "browse live public events in ChessPublisher Hub, or manage tournaments in ChessPublisher Web and Windows."
)
CSS = """<style id="macos-focus-styles">
  .hub-header-btn {
    flex: 0 0 auto;
    order: 2;
    white-space: nowrap;
    min-height: 44px;
    padding: 0 15px;
    border-color: #93b4e8;
    background: #eef5ff;
    color: #0e468f;
    font-weight: 750;
  }
  .hub-header-btn:hover {
    background: #dcebff;
    border-color: #6396e0;
    color: #09356e;
  }
  .hub-header-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #16a34a;
    box-shadow: 0 0 0 3px rgba(22, 163, 74, .18);
    flex: 0 0 auto;
  }
  .site-nav a.nav-hub-home {
    color: #0e468f;
    font-weight: 720;
  }
  @media (max-width: 1440px) {
    .hub-header-btn {
      order: 0;
    }
    .portal-nav + .hub-header-btn {
      margin-left: 0;
    }
  }
  @media (max-width: 760px) {
    .hub-header-btn {
      min-height: 40px;
      padding: 0 11px;
      font-size: .8125rem;
    }
  }
  @media (max-width: 560px) {
    .hub-header-btn {
      display: none;
    }
  }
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
<p class="macos-focus-label">Apple Silicon preview release · Build 21</p>
<h2 id="macos-focus-title">ChessPublisher for macOS.<br/>Built natively for Apple Silicon.</h2>
<p>Download the native Swift application for M-series Macs, featuring an arbiter-workflow grouped sidebar (Preparation, Tournament, Output), Cloud Tournaments under File, native Settings → Account &amp; Updates, verified FIDE C.07 tie-break &amp; Gacrux ruleset accuracy, live ChessPublisher Hub publishing with regulations management, Pin Board and round schedules, FIDE official reports, separated FIDE and national rating databases, improved Chess-Results &amp; TUNX parity, DGT PGN skeleton preparation, fixed board assignments, and bundled Gacrux and BBP engines.</p>
<div class="macos-focus-actions">
<a class="button button-primary" href="{DMG_URL}">Download macOS DMG (v1.3.5)</a>
<a class="macos-focus-secondary" href="{SHA_URL}">SHA-256 Checksum</a>
<a class="macos-focus-secondary" href="{RELEASE_CENTER}">macOS release center</a>
<a class="macos-focus-secondary" href="{FEEDBACK}">Share arbiter feedback</a>
</div>
</div>
<aside class="macos-focus-card" aria-labelledby="macos-status-title">
<h3 id="macos-status-title">Mac preview release</h3>
<dl>
<div><dt>Version</dt><dd>1.3.5 (Build 21)</dd></div>
<div><dt>Architecture</dt><dd>Apple Silicon (ARM64)</dd></div>
<div><dt>Target system</dt><dd>macOS 26 or later</dd></div>
<div><dt>Download size</dt><dd>50.1 MiB (52,573,937 bytes)</dd></div>
<div><dt>Signing</dt><dd>Ad-hoc signed preview (not notarized)</dd></div>
</dl>
<p>SHA-256:<code class="macos-focus-sha">{SHA256}</code></p>
<p>Drag ChessPublisher.app to Applications. Because this preview is not notarized yet, right-click it and choose <strong>Open</strong> (or use System Settings → Privacy &amp; Security → Open Anyway). <a class="macos-focus-secondary" href="{RELEASE_URL}">Release notes</a>. No FIDE endorsement is claimed.</p>
</aside>
</div>
</section>"""
NOTE = '<p class="macos-hero-note" id="macos-hero-note"><strong>Updated Apple Silicon preview:</strong> ChessPublisher for macOS 1.3.5 (Build 21) is now available with a grouped arbiter-workflow sidebar, Cloud Tournaments under File, native Settings → Account, and FIDE C.07 tie-break compliance fixes. <a href="#macos">Download the DMG</a>.</p>'
NAV = '<a data-macos-entry="nav" href="#macos">macOS</a>'
HUB_HEADER_BTN = '<a class="button button-secondary hub-header-btn" data-hub-entry="header" href="/tournaments"><span class="hub-header-dot" aria-hidden="true"></span>Tournament Hub</a>'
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


def patch_hub_header(html):
    # Remove any previous injected Hub header button before reinserting cleanly after Open Web Portal.
    html = re.sub(r'\s*<a\b[^>]*\bdata-hub-entry="header"[^>]*>.*?</a>', "", html, flags=re.S)
    portal_pattern = r'(<a\b(?=[^>]*\bdata-home-web-entry="nav")[^>]*>.*?</a>)'
    if re.search(portal_pattern, html, flags=re.S):
        html, count = re.subn(portal_pattern, lambda m: m.group(1) + "\n" + HUB_HEADER_BTN, html, count=1, flags=re.S)
        if count != 1:
            raise ValueError("Unable to insert Tournament Hub header button")

    # Label the primary nav /tournaments entry clearly as Tournament Hub (no BETA badge).
    def update_nav(match):
        nav_html = match.group(0)
        nav_html, replaced = re.subn(
            r'<a\b[^>]*\bhref="/tournaments"[^>]*>.*?</a>',
            '<a class="nav-hub-home" data-hub-entry="nav" href="/tournaments">Tournament Hub</a>',
            nav_html,
            count=1,
            flags=re.S,
        )
        if replaced != 1:
            raise ValueError("Missing /tournaments link inside #site-nav")
        return nav_html

    html, nav_count = re.subn(
        r'<nav\b(?=[^>]*\bid="site-nav")[^>]*>.*?</nav>',
        update_nav,
        html,
        count=1,
        flags=re.S,
    )
    if nav_count != 1:
        raise ValueError("Missing primary navigation block for Hub link")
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
    html = patch_hub_header(html)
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
    for marker in ('id="macos"', 'id="macos-hero-note"', 'id="macos-focus-styles"', 'data-macos-entry="nav"', 'data-macos-entry="footer"', 'data-hub-entry="nav"'):
        if html.count(marker) != 1:
            raise ValueError(f"Expected one Mac/Hub entry: {marker}")
    if 'data-home-web-entry="nav"' in html and html.count('data-hub-entry="header"') != 1:
        raise ValueError("Expected one Tournament Hub header button")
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


def is_superseded_macos_release_url(url):
    return (
        url.startswith("https://github.com/kbilyal/ChessPublisher/releases/")
        and ("macos-v1.3.0-b" in url or "macos-v1.3.1-b" in url or "macos-v1.3.2-b" in url or "macos-v1.3.3-b" in url or "macos-v1.3.4-b" in url or "macos-v1.3.5-b" in url)
    )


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
        if is_superseded_macos_release_url(url):
            continue
        if url not in new.hrefs:
            raise ValueError(f"Existing link lost: {url}")
    for token in ("Apple Silicon (ARM64)", "macOS 26 or later", "1.3.5 (Build 21)", "ChessPublisher-macOS-1.3.5-21.dmg", "not notarized", SHA256, "Tournament Hub"):
        if token not in after:
            raise ValueError(f"Missing accurate release/Hub token: {token}")
    if new.ids.count("club-affiliation") != 1 or CLUB_NOTE not in after:
        raise ValueError("Missing official club attribution")
    if patch(after) != after:
        raise ValueError("Mac download and Hub header patch is not idempotent")


if __name__ == "__main__":
    page = Path(sys.argv[1])
    before = page.read_text(encoding="utf-8")
    after = patch(before)
    validate(before, after)
    page.write_text(after, encoding="utf-8")
    print("macOS Apple Silicon Build 21 homepage download, Tournament Hub header, link preservation and idempotence: PASS")
