"""Install the public landing and contact pages and brand the existing public pages."""
from pathlib import Path
import re
import shutil
import sys

SOURCE = Path(__file__).resolve().parent
OLD_EMAIL = "kyamranbilyal@gmail.com"
CONTACT_EMAIL = "contact@chess-publisher.org"
BRAND_STYLES = '<link rel="stylesheet" href="/marketing.css?v=macos-first">'
ICON = "/assets/chesspublisher-mac.png"


def brand_page(html):
    html = html.replace(OLD_EMAIL, CONTACT_EMAIL)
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
    if BRAND_STYLES not in html:
        html = html.replace("</head>", f"  {BRAND_STYLES}\n</head>", 1)
    return html


def install(site):
    (site / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copyfile(SOURCE / "chesspublisher-mac.png", site / ICON.lstrip("/"))
    shutil.copyfile(SOURCE / "marketing.css", site / "marketing.css")
    for name in ("index.html", "contact.html"):
        shutil.copyfile(SOURCE / name, site / name)
    for page in site.glob("*.html"):
        html = page.read_text(encoding="utf-8")
        page.write_text(brand_page(html), encoding="utf-8")


if __name__ == "__main__":
    install(Path(sys.argv[1]))
