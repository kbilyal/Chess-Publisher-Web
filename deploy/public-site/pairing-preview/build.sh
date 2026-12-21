#!/usr/bin/env bash
set -euo pipefail

output="$(realpath -m "${1:?specify an output directory}")"
source="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$output/runtime"
cp "$source"/{index.html,styles.css,app.mjs,pairing-format.mjs,pairing-worker.mjs,demo.trf} "$output/"

cd "$work"
npm pack --silent --registry=https://registry.npmjs.org pyodide@0.29.3
python -m pip download --disable-pip-version-check --index-url https://pypi.org/simple --no-deps networkx==3.7 python-dateutil==2.9.0.post0 six==1.17.0
python - <<'PY'
import base64
import hashlib
from pathlib import Path

assert hashlib.sha256(Path('python_dateutil-2.9.0.post0-py2.py3-none-any.whl').read_bytes()).hexdigest() == (
    'a8b2bc7bffae282281c8140a97d3aa9c14da0b136dfe83f850eea9a5f7470427'
)
assert hashlib.sha256(Path('six-1.17.0-py2.py3-none-any.whl').read_bytes()).hexdigest() == (
    '4721f391ed90541fddacab5acf947aa0d3dc7d27b2e1e8eda2be8970586c3274'
)
assert base64.b64encode(hashlib.sha512(Path('pyodide-0.29.3.tgz').read_bytes()).digest()).decode() == (
    '22UBuhOJawj7vKUnS7/F3xK+515LJdjiMAHoCfuS6/PbHiOrSQVnYwDe+2sbVwiOZ3sMMexdXICew6NqOMQGgA=='
)
assert hashlib.sha256(Path('networkx-3.7-py3-none-any.whl').read_bytes()).hexdigest() == (
    'e3fd2c13a7814cee3746340d8d7f8598a67f16a58bf47fb7f8793fab6efca1b0'
)
PY

tar -xzf pyodide-0.29.3.tgz --strip-components=1 -C "$output/runtime" \
  package/pyodide.mjs package/pyodide.asm.js package/pyodide.asm.wasm package/pyodide-lock.json package/python_stdlib.zip
cp networkx-3.7-py3-none-any.whl "$output/runtime/networkx.whl"

commit=c9b15c1bf0417c620fc4cbaa4d52082327319e55
git init -q gacrux-source
git -C gacrux-source fetch -q --depth 1 https://github.com/OttoMilvang/TieBreakServer.git "$commit"
git -C gacrux-source checkout -q --detach FETCH_HEAD
test "$(git -C gacrux-source rev-parse HEAD)" = "$commit"
grep -Fq '__version__ = "1.12.66"' gacrux-source/gacrux/version.py
python - "$output/runtime/gacrux.zip" "$source/../../../engine/gacrux" "$commit" <<'PY'
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile

root = Path('gacrux-source')
# CP-TB-2026-01: isolate the Article 16.4.2 correction to the standings
# checker. Pairing code also imports gacrux.tiebreak, so preserve that
# upstream module byte-for-byte, and redirect only the checker entry point.
def replace_exact(raw, old, new):
    if raw.count(old) != 1:
        raise RuntimeError('CP-TB-2026-01 upstream patch context changed')
    return raw.replace(old, new)

source_dir = root / 'gacrux'
original = (source_dir / 'tiebreak.py').read_bytes()
patched = replace_exact(original,
    b'score = min(score, opointsfordraw * rounds)',
    b'score = min(score, opointsfordraw * self.rounds)')
patched = replace_exact(patched,
    b'# for intermediate rounds, the number of rounds played so far, for the last round, the total number of rounds in the tournament',
    b'# CP-TB-2026-01: use the scheduled tournament rounds for interim and final standings')
entrypoint = replace_exact((source_dir / 'tiebreakchecker.py').read_bytes(),
    b'from gacrux.tiebreak import tiebreak',
    b'from gacrux.tiebreak_cp_2026_01 import tiebreak')
entrypoint = replace_exact(entrypoint,
    b'from tiebreak import tiebreak',
    b'from tiebreak_cp_2026_01 import tiebreak')
with ZipFile(sys.argv[1], 'w', compression=ZIP_DEFLATED) as bundle:
    # dateutil and six are pure Python. Keep their licenses in the offline bundle.
    for pattern in ('python_dateutil-*.whl', 'six-*.whl'):
        with ZipFile(next(Path.cwd().glob(pattern))) as wheel:
            for name in wheel.namelist():
                bundle.writestr(name, wheel.read(name))
    for source in sorted(source_dir.glob('*.py')):
        if source.read_bytes() != (Path(sys.argv[2]) / source.name).read_bytes():
            raise RuntimeError(f'Gacrux source differs from the server copy: {source.name}')
        if source.name == 'tiebreakchecker.py':
            bundle.writestr('gacrux/tiebreakchecker.py', entrypoint)
        else:
            bundle.write(source, source.relative_to(root))
    bundle.writestr('gacrux/tiebreak_cp_2026_01.py', patched)
    bundle.writestr('CP-TB-PATCH.txt',
        f'CP-TB-2026-01; upstream {sys.argv[3]}; FIDE C.07 16.4.2')
    bundle.write(root / 'LICENSE', 'GACRUX-LICENSE.txt')
    assert bundle.read('gacrux/tiebreak.py') == original
PY
