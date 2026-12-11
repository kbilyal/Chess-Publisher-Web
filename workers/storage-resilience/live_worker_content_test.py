#!/usr/bin/env python3
"""Self-contained tests for live_worker_content.py (synthetic data only)."""
import hashlib
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
HELPER = HERE / 'live_worker_content.py'
BOUNDARY = 'cpTestBoundary'


def multipart(parts):
    chunks = []
    for name, content_type, data in parts:
        chunks.append(
            f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="{name}"; filename="{name}"\r\n'
            f'Content-Type: {content_type}\r\n\r\n'.encode() + data + b'\r\n'
        )
    chunks.append(f'--{BOUNDARY}--\r\n'.encode())
    return b''.join(chunks)


def run(*args):
    return subprocess.run([sys.executable, str(HELPER), *args], capture_output=True, text=True)


def main():
    target = b'export default { fetch() { return new Response("ok"); } };\n//# sourceMappingURL=hub-worker.js.map\n'
    baseline = b'export default { fetch() { return new Response("old"); } };\n'
    baseline_sha = hashlib.sha256(baseline).hexdigest()
    cases = [
        ('exact', [('worker.js', 'application/javascript+module', target)], 0),
        ('exact with map part', [('worker.js', 'application/javascript+module', target), ('worker.js.map', 'application/source-map', b'{}')], 0),
        ('source map comment stripped', [('worker.js', 'application/javascript+module', target.split(b'//# sourceMappingURL')[0])], 0),
        ('baseline still served', [('worker.js', 'application/javascript+module', baseline)], 2),
        ('unexpected code', [('worker.js', 'application/javascript+module', target.replace(b'ok', b'XX'))], 1),
    ]
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / 'target.js').write_bytes(target)
        failures = 0
        for label, parts, expected in cases:
            (tmp / 'live.multipart').write_bytes(multipart(parts))
            result = run('verify', str(tmp / 'live.multipart'), str(tmp / 'target.js'), baseline_sha)
            ok = result.returncode == expected
            failures += 0 if ok else 1
            print(f"{'PASS' if ok else 'FAIL'} {label}: exit {result.returncode} (expected {expected})")
            if not ok:
                print(result.stdout, result.stderr)
        (tmp / 'live.multipart').write_bytes(multipart([
            ('a.js', 'application/javascript+module', target),
            ('b.js', 'application/javascript+module', target),
        ]))
        result = run('verify', str(tmp / 'live.multipart'), str(tmp / 'target.js'), baseline_sha)
        ok = result.returncode != 0
        failures += 0 if ok else 1
        print(f"{'PASS' if ok else 'FAIL'} multiple executables rejected: exit {result.returncode}")
    if failures:
        raise SystemExit(f'{failures} live_worker_content test(s) failed')
    print('LIVE_WORKER_CONTENT_TESTS=PASS')


if __name__ == '__main__':
    main()
