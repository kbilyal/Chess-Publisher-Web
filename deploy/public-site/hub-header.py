"""Idempotently add the ChessPublisher Hub page header and unify Tournament Hub header links across public pages."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

HUB_NAV_STYLE = """<style id="cp-hub-nav-styles">
  .site-nav a.nav-hub {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0 13px;
    border: 1px solid #b9d6fb;
    border-radius: 10px;
    background: #eef5ff;
    color: #0e468f;
    font-weight: 740;
  }
  .site-nav a.nav-hub:hover {
    background: #dcebff;
    border-color: #79acec;
    color: #09356e;
  }
  .site-nav a.nav-hub.tournaments-nav-active {
    background: #125dbb;
    border-color: #125dbb;
    color: #ffffff;
  }
  .site-nav a.nav-hub .nav-hub-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #16a34a;
    flex: 0 0 auto;
  }
  .site-nav a.nav-hub.tournaments-nav-active .nav-hub-dot {
    background: #86efac;
  }
</style>"""

HUB_HERO_HTML = """<header class="cp-hub-hero" id="hubPageHeader" aria-labelledby="hubPageTitle">
  <h1 id="hubPageTitle">Tournament Hub</h1>
</header>"""


def unify_subpage_header(html: str) -> str:
    html = re.sub(r'\n?[ \t]*<style id="cp-hub-nav-styles">.*?</style>', "", html, flags=re.S)
    if "</head>" not in html:
        raise ValueError("Missing </head> tag")
    html = html.replace("</head>", f"  {HUB_NAV_STYLE}\n</head>", 1)

    def rewrite_tournaments_link(match: re.Match[str]) -> str:
        tag = match.group(0)
        is_active = 'tournaments-nav-active' in tag or 'aria-current="page"' in tag
        if is_active:
            return (
                '<a class="nav-hub tournaments-nav-active" aria-current="page" '
                'data-hub-entry="nav" href="/tournaments">'
                '<span class="nav-hub-dot" aria-hidden="true"></span>Tournament Hub</a>'
            )
        return (
            '<a class="nav-hub" data-hub-entry="nav" href="/tournaments">'
            '<span class="nav-hub-dot" aria-hidden="true"></span>Tournament Hub</a>'
        )

    def rewrite_nav(match: re.Match[str]) -> str:
        nav_html = match.group(0)
        nav_html, count = re.subn(
            r'<a\b[^>]*\bhref="/tournaments"[^>]*>.*?</a>',
            rewrite_tournaments_link,
            nav_html,
            count=1,
            flags=re.S,
        )
        if count != 1:
            raise ValueError("Missing /tournaments link in #site-nav")
        return nav_html

    html, nav_count = re.subn(
        r'<nav\b(?=[^>]*\bid="site-nav")[^>]*>.*?</nav>',
        rewrite_nav,
        html,
        count=1,
        flags=re.S,
    )
    if nav_count != 1:
        raise ValueError("Missing #site-nav navigation")
    return html


def patch_tournaments_page(html: str) -> str:
    # The directory is for spectators, not product acquisition. Site-wide
    # sign-in remains available in the account header.
    html = re.sub(
        r'<a\b(?=[^>]*\bhref=["\'](?:/app/?|(?:index\.html|/)?#(?:download|macos))["\'])[^>]*>.*?</a>',
        '', html, flags=re.S | re.I,
    )
    # Replace the legacy product menu while keeping the Hub controls separate.
    html = re.sub(
        r'(<nav\b(?=[^>]*\bid="site-nav")[^>]*>).*?</nav>',
        r'''\1
        <a href="/tournaments" aria-current="page">Tournament Hub</a>
        <a href="/download#features">About</a>
        <a href="/download">Download</a>
        <a href="/app/">ChessPublisher Web</a>
        <a href="/contact">Contact</a>
      </nav>''', html, count=1, flags=re.S,
    )
    html = unify_subpage_header(html)
    html = html.replace('href="index.html"', 'href="/"').replace('href="index.html#features"', 'href="/download#features"')
    html = html.replace('<p>Open-source chess tournament management software for Windows.</p>', '')
    html = re.sub(
        r'<title>.*?</title>',
        '<title>Tournament Hub | ChessPublisher</title>',
        html,
        count=1,
        flags=re.S,
    )
    html = re.sub(
        r'<meta\b(?=[^>]*\bproperty=["\']og:title["\'])[^>]*>',
        '<meta property="og:title" content="Tournament Hub | ChessPublisher">',
        html,
        count=1,
        flags=re.I,
    )
    html = re.sub(r'\n?<header class="cp-hub-hero" id="hubPageHeader".*?</header>', "", html, flags=re.S)
    anchor = '<div id="directoryView">'
    if html.count(anchor) != 1:
        raise ValueError(f"Expected one {anchor} in tournaments.html; found {html.count(anchor)}")
    html = html.replace(anchor, anchor + "\n" + HUB_HERO_HTML, 1)
    if html.count('id="hubPageHeader"') != 1:
        raise ValueError("Missing or duplicated #hubPageHeader")
    return html


def verify_html(html: str, name: str) -> None:
    parser = HTMLParser()
    parser.feed(html)
    parser.close()
    if 'nav-beta-index">BETA' in html:
        raise ValueError(f"Unexpected legacy BETA badge remained in {name}")


def main(site_dir: Path) -> None:
    tournaments = site_dir / "tournaments.html"
    if tournaments.exists():
        before = tournaments.read_text(encoding="utf-8")
        after = patch_tournaments_page(before)
        verify_html(after, "tournaments.html")
        if patch_tournaments_page(after) != after:
            raise ValueError("tournaments.html Hub header patch is not idempotent")
        tournaments.write_text(after, encoding="utf-8")
        homepage = after.replace('content="https://chess-publisher.org/tournaments"', 'content="https://chess-publisher.org/"')
        (site_dir / "index.html").write_text(homepage, encoding="utf-8")

    for name in ("user-manual.html", "macos-user-manual.html", "support.html", "contact.html", "news-web-companion-linux-2026.html"):
        page = site_dir / name
        if not page.exists():
            continue
        before = page.read_text(encoding="utf-8")
        if 'id="site-nav"' not in before or 'href="/tournaments"' not in before:
            continue
        after = unify_subpage_header(before)
        verify_html(after, name)
        if unify_subpage_header(after) != after:
            raise ValueError(f"{name} Hub header patch is not idempotent")
        page.write_text(after, encoding="utf-8")

    print("ChessPublisher Hub page header and unified site-wide Tournament Hub nav: PASS")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
