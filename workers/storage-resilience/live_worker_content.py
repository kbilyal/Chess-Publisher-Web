#!/usr/bin/env python3
"""Exact live Hub Worker content verification helpers (no credentials, no tournament data).

Usage:
  live_worker_content.py sha <multipart-file>
      Prints "raw=<sha256> normalized=<sha256> size=<bytes>" for the single executable module.
  live_worker_content.py verify <multipart-file> <target-bundle> [baseline-sha256]
      Exit 0 when the live executable equals the target bundle byte-for-byte, or equals it after
      removing only a trailing `//# sourceMappingURL=` comment line (Cloudflare may rewrite or drop
      that comment when a source map part is uploaded). Exit 2 when the live executable still equals
      the baseline (propagation lag). Exit 1 otherwise, printing size/offset diagnostics with short
      context windows from the public bundle source only.
"""
import hashlib
import re
import sys
from email.parser import BytesParser
from email.policy import default
from pathlib import Path

SOURCE_MAP_COMMENT = re.compile(rb'(?:\r?\n)?//# sourceMappingURL=[^\r\n]*\s*\Z')


def executable_from_multipart(raw: bytes) -> bytes:
    first = raw.splitlines()[0].decode('ascii', 'strict')
    if not first.startswith('--'):
        raise SystemExit('Unexpected live Worker download format')
    msg = BytesParser(policy=default).parsebytes(
        (f'Content-Type: multipart/form-data; boundary={first[2:]}\r\nMIME-Version: 1.0\r\n\r\n').encode() + raw
    )
    sources = [
        part.get_payload(decode=True) or b''
        for part in msg.iter_parts()
        if part.get_content_type() != 'application/source-map' and not (part.get_filename() or '').endswith('.map')
    ]
    if len(sources) != 1:
        raise SystemExit(f'Expected exactly 1 executable module, got {len(sources)}')
    return sources[0]


def normalize(data: bytes) -> bytes:
    return SOURCE_MAP_COMMENT.sub(b'', data).rstrip(b'\r\n')


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def first_difference(a: bytes, b: bytes) -> int:
    limit = min(len(a), len(b))
    for index in range(limit):
        if a[index] != b[index]:
            return index
    return limit


def main(argv):
    if len(argv) >= 3 and argv[1] == 'sha':
        live = executable_from_multipart(Path(argv[2]).read_bytes())
        print(f'raw={sha(live)} normalized={sha(normalize(live))} size={len(live)}')
        return 0
    if len(argv) >= 4 and argv[1] == 'verify':
        live = executable_from_multipart(Path(argv[2]).read_bytes())
        target = Path(argv[3]).read_bytes()
        baseline = argv[4] if len(argv) >= 5 else ''
        print(f'live raw={sha(live)} size={len(live)}; target raw={sha(target)} size={len(target)}')
        if live == target:
            print('LIVE_CONTENT_MATCH=EXACT')
            return 0
        if normalize(live) == normalize(target):
            print('LIVE_CONTENT_MATCH=EXACT_EXCEPT_SOURCE_MAP_COMMENT')
            return 0
        if baseline and sha(live) == baseline:
            print('LIVE_CONTENT_MATCH=BASELINE_STILL_SERVED')
            return 2
        offset = first_difference(live, target)
        start = max(0, offset - 80)
        print(f'LIVE_CONTENT_MATCH=MISMATCH first_difference_offset={offset}')
        print('live window:  ', repr(live[start:offset + 80]))
        print('target window:', repr(target[start:offset + 80]))
        print('live tail:    ', repr(live[-120:]))
        print('target tail:  ', repr(target[-120:]))
        return 1
    print(__doc__)
    return 64


if __name__ == '__main__':
    sys.exit(main(sys.argv))
