from pathlib import Path
import hashlib
import re
import sys


site_dir = Path(sys.argv[1])
css_tag = '<link href="/site-auth.css?v=20261124-web-entry" rel="stylesheet"/>'
js_tag = '<script defer="" src="/site-auth.js?v=20270102-hub-home"></script>'

pages = [
    site_dir / "download.html",
    site_dir / "tournaments.html",
    site_dir / "tournaments" / "index.html",
    site_dir / "user-manual.html",
    site_dir / "macos-user-manual.html",
    site_dir / "support.html",
    site_dir / "contact.html",
    site_dir / "news-october-2026.html",
    site_dir / "news-release-1.06.00.html",
    site_dir / "news-web-companion-linux-2026.html",
]

# Content-version both assets since the Hub HTML is reused from production.
theme = []
for name in ("theme.js", "theme.css"):
    data = Path(__file__).with_name(name).read_bytes()
    (site_dir / name).write_bytes(data)
    url = f"/{name}?v={hashlib.sha256(data).hexdigest()[:12]}"
    theme.append(f'<script src="{url}"></script>' if name.endswith(".js")
                 else f'<link rel="stylesheet" href="{url}">')

updated = 0
for page in pages:
    if not page.exists():
        continue
    html = page.read_text(encoding="utf-8")
    html = re.sub(r'\s*<link\b[^>]*href=["\']/?site-auth\.css[^"\']*["\'][^>]*/>\s*', "\n", html, flags=re.I)
    html = re.sub(r'\s*<script\b[^>]*src=["\']/?site-auth\.js[^"\']*["\'][^>]*>\s*</script>\s*', "\n", html, flags=re.I)
    html = re.sub(r'\s*<script src="/theme[.]js[?]v=[a-f0-9]+"></script>', '', html)
    html = re.sub(r'\s*<link rel="stylesheet" href="/theme[.]css[?]v=[a-f0-9]+">', '', html)
    if "</head>" not in html:
        raise SystemExit(f"{page} has no </head> insertion point")
    html = html.replace("</head>", f"  {css_tag}\n  {js_tag}\n  {theme[0]}\n  {theme[1]}\n</head>", 1)
    page.write_text(html, encoding="utf-8")
    updated += 1

if updated == 0:
    raise SystemExit("No public HTML files found to inject site-auth")
print(f"Injected site-auth into {updated} public HTML pages.")
