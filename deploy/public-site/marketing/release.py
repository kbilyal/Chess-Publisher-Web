"""Prepare website metadata for an already published ad-hoc Apple Silicon preview."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.request import urlopen

FILE = Path(__file__).with_name("release.json")
PUBLIC = ("kbilyal/ChessPublisher", "kbilyal/ChessPublisher-Releases")
VERSION = r"[0-9]+\.[0-9]+\.[0-9]+"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def fields(record):
    r = dict(record)
    require(r["repository"] in PUBLIC and re.fullmatch(VERSION, r["version"]), "Unexpected repository or version")
    for key in ("build", "bytes"):
        require(type(r[key]) is int and r[key] > 0, "Invalid " + key)
    require(re.fullmatch("[0-9a-f]{64}", r["sha256"]), "Invalid SHA-256")
    r["tag"] = "macos-v{version}-b{build}".format(**r)
    r["stem"] = "ChessPublisher-macOS-{version}-{build}".format(**r)
    r["size"] = f'{r["bytes"] / 1048576:.1f} MiB'
    r["base"] = "https://github.com/" + r["repository"]
    r["asset"] = "{base}/releases/download/{tag}/{stem}".format(**r)
    return r


def load():
    return fields(json.loads(FILE.read_text()))


def render(html, release):
    return re.sub(r"\{\{mac\.(\w+)\}\}", lambda m: str(release[m[1]]), html)


def digest(stream):
    h = hashlib.sha256()
    size = 0
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        size += len(block)
        h.update(block)
    return h.hexdigest(), size


def checksum(text, name, sha):
    require(text.strip().split() == [sha, name], "Checksum or DMG filename mismatch")


def local(dmg, repository):
    match = re.fullmatch(rf"ChessPublisher-macOS-({VERSION})-([1-9][0-9]*)\.dmg", dmg.name)
    require(match, "Expected ChessPublisher-macOS-VERSION-BUILD.dmg")
    with dmg.open("rb") as stream:
        sha, size = digest(stream)
    checksum(dmg.with_name(dmg.stem + "-SHA256.txt").read_text(), dmg.name, sha)
    return dict(repository=repository, version=match[1], build=int(match[2]), bytes=size, sha256=sha)


def identity(repo_id, names, private):
    repo = json.loads(subprocess.check_output(["gh", "api", f"repositories/{repo_id}"]))
    require(repo["id"] == repo_id and repo["full_name"] in names and repo["private"] is private,
            f"Repository identity or visibility mismatch for {repo_id}")
    return repo["full_name"]


def verify_public(r):
    # No credentials on requests to public assets, including redirects.
    with urlopen(f'https://api.github.com/repos/{r["repository"]}', timeout=30) as response:
        repo = json.load(response)
    require(repo["id"] == 1520417193 and not repo["private"] and repo["full_name"] == r["repository"],
            "Resolve the current public repository name before deploying")
    with urlopen(f'https://api.github.com/repos/{r["repository"]}/releases/tags/{r["tag"]}', timeout=30) as response:
        release = json.load(response)
    require(release["tag_name"] == r["tag"] and release["prerelease"] and not release["draft"]
            and (release["body"] or "").strip(), "Expected a published preview with release notes")
    assets = release["assets"]
    require(sorted(a["name"] for a in assets) == [r["stem"] + "-SHA256.txt", r["stem"] + ".dmg"],
            "Expected only DMG and checksum")
    with urlopen(r["asset"] + "-SHA256.txt", timeout=30) as response:
        checksum(response.read(4096).decode(), r["stem"] + ".dmg", r["sha256"])
    with urlopen(r["asset"] + ".dmg", timeout=90) as response:
        require(digest(response) == (r["sha256"], r["bytes"]), "Public DMG differs from verified artifact")


def validate_update(old, new):
    require(new["build"] >= old["build"], "Older build refused. Use a reviewed revert for rollback.")
    require(tuple(map(int, new["version"].split("."))) >= tuple(map(int, old["version"].split("."))),
            "Older version refused")
    if new["build"] == old["build"]:
        require(all(new[k] == old[k] for k in ("version", "bytes", "sha256")), "Build already used")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--prepare", type=Path, metavar="DMG", help="Verify local and public assets, then update release.json")
    mode.add_argument("--check-local", type=Path, metavar="DMG", help="Compare an offline installer with release.json")
    mode.add_argument("--verify-public", action="store_true")
    mode.add_argument("--filename", action="store_true")
    args = parser.parse_args()
    current = load()
    if args.filename:
        print(current["stem"] + ".dmg")
        return
    if args.check_local:
        require(fields(local(args.check_local, current["repository"])) == current, "Local artifact differs from release.json")
    elif args.prepare:
        identity(1514270561, ("kbilyal/ChessPublisher-macOS",), True)
        repository = identity(1520417193, PUBLIC, False)
        record = local(args.prepare, repository)
        validate_update(current, record)
        current = fields(record)
        verify_public(current)
        temp = FILE.with_suffix(".json.tmp")
        temp.write_text(json.dumps(record, indent=2) + "\n")
        temp.replace(FILE)
    else:
        verify_public(current)
    print(current["tag"], current["size"], current["sha256"])


if __name__ == "__main__":
    main()
