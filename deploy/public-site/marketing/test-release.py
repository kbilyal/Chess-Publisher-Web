"""Offline release checks. No GitHub writes or network traffic."""
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import release


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.current = release.load()
        self.data = b"fixture only"
        self.sha = hashlib.sha256(self.data).hexdigest()
        self.new = release.fields(dict(repository=release.PUBLIC[0], version="99.0.1",
                                       build=self.current["build"] + 1, bytes=len(self.data), sha256=self.sha))
        self.name = self.new["stem"] + ".dmg"
        self.check = self.new["stem"] + "-SHA256.txt"
        self.line = self.sha + "  " + self.name + "\n"

    def test_prepare(self):
        with tempfile.TemporaryDirectory() as folder:
            dmg = Path(folder) / self.name
            dmg.write_bytes(self.data)
            (Path(folder) / self.check).write_text(self.line)
            record = release.local(dmg, release.PUBLIC[0])
            self.assertEqual(release.fields(record), self.new)
            release.validate_update(self.current, record)
            dmg.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                release.local(dmg, release.PUBLIC[0])

    def test_public(self):
        repo = dict(id=1520417193, private=False, full_name=self.new["repository"])
        meta = dict(tag_name=self.new["tag"], draft=False, prerelease=True, body="Preview",
                    assets=[dict(name=self.name), dict(name=self.check)])
        def verify(data):
            responses = [json.dumps(repo).encode(), json.dumps(meta).encode(), self.line.encode(), data]
            with patch.object(release, "urlopen", side_effect=list(map(io.BytesIO, responses))):
                release.verify_public(self.new)
        verify(self.data)
        with self.assertRaises(ValueError):
            verify(b"wrong public installer")
        meta["draft"] = True
        with self.assertRaises(ValueError):
            verify(self.data)

    def test_reuse(self):
        for build in (self.current["build"], self.current["build"] - 1):
            with self.assertRaises(ValueError):
                release.validate_update(self.current, dict(self.new, build=build))

    def test_pages(self):
        for name in ("index.html", "macos-user-manual.html", "user-manual.html"):
            page = release.render(release.FILE.with_name(name).read_text(), self.new)
            self.assertNotIn("{{mac.", page)
            self.assertNotIn(self.current["stem"], page)
            self.assertIn("{version} (Build {build})".format(**self.new), page)
            if name != "user-manual.html":
                self.assertIn(self.new["asset"] + ".dmg", page)
                self.assertIn(self.new["asset"] + "-SHA256.txt", page)
            if name == "macos-user-manual.html":
                self.assertIn(self.sha, page)


if __name__ == "__main__":
    unittest.main()
