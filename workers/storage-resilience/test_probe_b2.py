import contextlib
import importlib.util
import io
import os
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("probe", Path(__file__).with_name("probe-b2-readonly.py"))
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)

class ProbeTest(unittest.TestCase):
    def run_probe(self, responses, env=None):
        output = io.StringIO()
        with patch.dict(os.environ, env if env is not None else {
            "CP_B2_PROBE_KEY_ID": "id-fixture", "CP_B2_PROBE_KEY": "key-fixture", "CP_B2_PROBE_BUCKET_ID": "bucket-fixture"
        }, clear=True), patch.object(probe, "request", side_effect=responses) as call, contextlib.redirect_stdout(output):
            code = probe.main()
        return code, call.call_args_list, output.getvalue()

    def auth(self, url="https://api001.backblazeb2.com", caps=("listFiles",)):
        return {"authorizationToken":"token-fixture","apiInfo":{"storageApi":{"apiUrl":url,"allowed":{"capabilities":list(caps),"namePrefix":"diagnostic/"}}}}

    def test_missing_secret_blocks_without_network(self):
        code, calls, out = self.run_probe([], {})
        self.assertEqual(code, 2)
        self.assertFalse(calls)

    def test_auth_failure_does_not_repeat(self):
        code, calls, out = self.run_probe([None])
        self.assertEqual(code, 1)
        self.assertEqual(len(calls), 1)

    def test_listing_uses_bounded_bucket_and_does_not_log_data(self):
        code, calls, out = self.run_probe([self.auth(), {"files":[{"fileName":"private-fixture"}]}])
        self.assertEqual(code, 0)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[1].args[3], {"bucketId":"bucket-fixture","maxFileCount":1,"prefix":"diagnostic/"})
        for secret in ("key-fixture","token-fixture","bucket-fixture","private-fixture"):
            self.assertNotIn(secret, out)
        self.assertIn("snapshot reads/writes NOT verified", out)

    def test_untrusted_origin_cannot_receive_token(self):
        for url in ("http://api001.backblazeb2.com","https://api001.backblazeb2.com.evil.example","https://evil.example","https://api001.backblazeb2.com:8443"):
            code,calls,out=self.run_probe([self.auth(url)])
            self.assertEqual(code,1)
            self.assertEqual(len(calls),1)

    def test_no_list_permission_blocks(self):
        code,calls,out=self.run_probe([self.auth(caps=("readFiles",))])
        self.assertEqual(code,2)
        self.assertEqual(len(calls),1)

if __name__ == "__main__":
    unittest.main()
