"""Install the public landing and contact pages and brand the existing public pages."""
from pathlib import Path
import re
import shutil
import sys

from release import load, render

SOURCE = Path(__file__).resolve().parent
OLD_EMAIL = "kyamranbilyal@gmail.com"
CONTACT_EMAIL = "contact@chess-publisher.org"
BRAND_STYLES = '<link rel="stylesheet" href="/marketing.css?v=macos-first-publishing-v3">'
ICON = "/assets/chesspublisher-mac.png"


def brand_page(html):
    html = html.replace(OLD_EMAIL, CONTACT_EMAIL)
    # Older support and news pages used fragments on the former landing page.
    html = re.sub(r'href="(?:/?index[.]html|/)#(features|workflow|release-notes|macos|download|open-source|screenshots)"',
                  lambda m: 'href="/download#' + {"open-source": "project-links", "screenshots": "features"}.get(m[1], m[1]) + '"', html)
    html = re.sub(
        r'(?P<attribute>\b(?:src|href)=["\'])/?assets/chess-publisher-icon\.png(?=["\'])',
        lambda match: match["attribute"] + ICON,
        html,
    )
    html = re.sub(
        r'(<a\b[^>]*\bclass=["\'][^"\']*\bbrand\b[^"\']*["\'][^>]*>\s*'
        r'<img\b[^>]+>\s*<span>)Chess-Publisher(</span>)',
        r'\1ChessPublisher\2',
        html,
    )

    def add_brand_class(match):
        tag = match[0]
        body_class = re.search(r'\bclass=(["\'])([^"\']*)\1', tag)
        if body_class is None:
            return tag[:-1] + ' class="cp-public-brand">'
        if "cp-public-brand" in body_class[2].split():
            return tag
        return tag[:body_class.end(2)] + " cp-public-brand" + tag[body_class.end(2):]

    html = re.sub(r"<body\b[^>]*>", add_brand_class, html, count=1)
    html = re.sub(r'<link\b[^>]*href="/marketing[.]css(?:\?[^"]*)?"[^>]*>', BRAND_STYLES, html)
    if BRAND_STYLES not in html:
        html = html.replace("</head>", f"  {BRAND_STYLES}\n</head>", 1)
    return html


def account_manual(html):
    """Update the current public manual, retaining the existing section IDs."""
    html = html.replace("Organizer Tokens, regulations", "account sign-in, regulations")
    html = html.replace("Organizer Token access, schedules", "account sign-in, schedules")
    html = html.replace(
        'href="mailto:contact@chess-publisher.org?subject=Chess-Publisher%20Organizer%20Token%20Request">Request Organizer Token',
        'href="/app/">Sign in to ChessPublisher',
    )
    html = html.replace("Hub &amp; Organizer Token", "Hub &amp; account access")
    html = html.replace("Hub & Organizer Token", "Hub & account access")
    html = html.replace(
        "Organizer Tokens are personal publishing credentials for the Chess-Publisher Hub. Tournament-management credentials are handled by the application for individual tournaments. Never share your Organizer Token publicly.",
        "Sign in to your own organizer account. The application handles private device and tournament-management credentials. Never share credentials or private tournament data.",
    )
    access = """<section class="manual-section" id="hub-access">
          <div class="manual-section-head"><span class="manual-section-number">11</span><div><h2>Online Tournament Hub and account access</h2><p>Sign in to manage your tournaments.</p></div></div>
          <p>Public visitors can browse published tournaments without signing in. To manage private tournaments and publish updates, <a href="/app/">sign in to ChessPublisher</a>.</p>
          <ol class="manual-steps">
            <li>Sign in to your own account in Chess-Publisher for Web, or choose Sign in with Google in the current Mac application.</li>
            <li>Open My Tournaments to find tournaments linked to your account.</li>
            <li>Sign out when using a shared device.</li>
          </ol>
          <div class="manual-note"><strong>Existing organizers:</strong> If you used a legacy organizer credential and cannot see your previous tournaments, contact support for help recovering your existing account. Do not create duplicate publications or send credentials by email.</div>
        </section>"""
    html = re.sub(r'<section class="manual-section" id="hub-access">.*?</section>', lambda _: access, html, count=1, flags=re.S)
    html = html.replace("Confirm your Organizer Token is verified.", "Confirm that you are signed in to the correct organizer account (or connected in a legacy desktop version).")
    html = html.replace("Organizer Token rejected</td><td>Confirm you entered the personal Organizer Token exactly, without extra spaces or quotes. If it has been revoked or exposed, contact the project owner for replacement.", "Cannot sign in</td><td>Confirm the correct account and internet connection. If you cannot access your existing tournaments, contact support.")
    html = html.replace("Verify Organizer Token status", "Verify account connection")
    html = html.replace("never include your Organizer Token", "never include credentials")
    html = html.replace("Contact, support and Organizer Token requests", "Contact and support")
    html = re.sub(
        r'<h3>Requesting an Organizer Token</h3>.*?<div class="manual-note">.*?</div>',
        '<h3>Organizer account access</h3><p><a href="/app/">Sign in to ChessPublisher</a> to manage your own tournaments. Contact support if an existing tournament is missing from your account.</p>',
        html, count=1, flags=re.S,
    )
    return html


def install(site):
    (site / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SOURCE / "chesspublisher-mac.png", site / ICON.lstrip("/"))
    shutil.copyfile(SOURCE / "marketing.css", site / "marketing.css")
    release = load()
    for name in ("index.html", "contact.html", "user-manual.html", "macos-user-manual.html"):
        destination = site / ("download.html" if name == "index.html" else name)
        destination.write_text(render((SOURCE / name).read_text(encoding="utf-8"), release), encoding="utf-8")
    for page in site.glob("*.html"):
        html = page.read_text(encoding="utf-8")
        # The shared app.js writes the year on both archived news pages.
        if page.name in {"news-web-companion-linux-2026.html", "news-october-2026.html"} and 'id="year"' not in html:
            footer = '<div class="shell footer-bottom"><span>© <span id="year"></span> ChessPublisher</span></div>'
            html = html.replace("</footer>", footer + "</footer>", 1)
        if page.name == "user-manual.html":
            html = account_manual(html)
        page.write_text(brand_page(html), encoding="utf-8")


if __name__ == "__main__":
    install(Path(sys.argv[1]))
