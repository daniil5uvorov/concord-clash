import unittest
from builder.server import request_path
from builder.core import SCHEMA

class Requests(unittest.TestCase):
    def test_only_canonical_build_paths(self):
        path = "/" + SCHEMA + "/aarch64/ss,vless/upx/"
        self.assertEqual(request_path(path + "manifest"), ("aarch64/ss,vless/upx","manifest"))
        for bad in [path+"../secret",path+"concord?file=x",path.replace("ss,vless","vless,ss")+"manifest",path+"secret"]:
            with self.assertRaises(ValueError):
                request_path(bad)
