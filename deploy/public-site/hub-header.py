"""Idempotently add the ChessPublisher Hub page header and unify Tournament Hub header links across public pages."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys

from marketing.release import load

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
  .hub-tools { display: none; }
  .site-header .hub-tool {
    display: inline-flex; gap: 7px; align-items: center; min-height: 44px;
    padding: 0 10px; border-radius: 9px; color: #334860;
    font-size: 14px; font-weight: 600; white-space: nowrap; text-decoration: none;
  }
  .site-header .hub-tool svg { color: #356597; flex: none; }
  .site-header .hub-tool:hover { background: #edf4fb; color: #123e6b; }
  .site-header .hub-tool:focus-visible { outline: 2px solid #125dbb; outline-offset: 1px; }
  @media (min-width: 760px) and (max-width: 1440px) {
    .site-header .hub-tools { display: flex; margin-left: auto; gap: 4px; }
    .site-header .hub-tools ~ .nav-toggle { margin-left: 0; }
    .site-header .hub-tools ~ .cp-site-auth-slot { order: -1; }
    .site-header .nav-shell:has(.hub-tools) > .brand { order: -2; }
    .site-header .site-nav .hub-tool { display: none; }
  }
  @media (min-width: 760px) and (max-width: 979px) {
    .hub-tools .hub-tool span { display: none; }
    .hub-tools .hub-tool { width: 44px; justify-content: center; }
  }
  @media (max-width: 759px) {
    .site-header .site-nav:has(.hub-tool) { max-height: calc(100dvh - 84px); overflow-y: auto; }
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
    # On mid-sized screens the normal navigation is collapsed into the menu.
    # Remove the previous inline copy before rebuilding from the current release.
    html = re.sub(r'<div class="hub-tools".*?</div>\s*', '', html, flags=re.S)
    shortcuts = (
        (load()["asset"] + ".dmg", "Download for Mac", "Download for Mac installer (Apple Silicon preview)",
         "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"),
        ("/macos-user-manual.html", "User Manual", "User Manual for macOS",
         "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15"),
        ("/app/", "Web App", "Web App",
         "M3 4h18v16H3zM3 9h18M6 6.5h.2M9 6.5h.2"),
    )
    links = "".join(
        f'<a class="hub-tool" href="{url}" aria-label="{label}" title="{label}">'
        f'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        f'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        f'<path d="{icon}"/></svg><span>{text}</span></a>'
        for url, text, label, icon in shortcuts
    )
    html = html.replace('<button class="nav-toggle"',
                        f'<div class="hub-tools" role="group" aria-label="ChessPublisher shortcuts">{links}</div>\n      <button class="nav-toggle"', 1)
    html = re.sub(
        r'(<nav\b(?=[^>]*\bid="site-nav")[^>]*>).*?</nav>',
        lambda m: m[1] + f'''
        <a href="/tournaments" aria-current="page">Tournament Hub</a>
        {links}
        <a href="/download">App info &amp; releases</a>
        <a href="/download#features">About</a>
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
