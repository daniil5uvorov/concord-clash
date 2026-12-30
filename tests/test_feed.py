import gzip
import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'packaging'))
import feed


class Feed(unittest.TestCase):
    def test_ipk_index(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            package = folder / 'luci-app-concord-clash_2.1.0-r1_all.ipk'
            package.write_bytes(b'package')
            feed.index(package, 'Package: luci-app-concord-clash\nArchitecture: all\nDescription: Test\n')
            raw = (folder / 'Packages').read_bytes()
            self.assertEqual(gzip.decompress((folder / 'Packages.gz').read_bytes()), raw)
            self.assertIn('SHA256sum: ' + hashlib.sha256(b'package').hexdigest(), raw.decode())
            self.assertIn('Size: 7\n', raw.decode())
            self.assertIn('Filename: ' + package.name, raw.decode())
            self.assertNotIn((64 + len(raw)) % 128, (110, 111))

    def test_only_one_universal_package(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            with self.assertRaises(ValueError):
                feed.one(folder, '*_all.ipk')
            for name in ['a_all.ipk', 'b_all.ipk']:
                (folder / name).touch()
            with self.assertRaises(ValueError):
                feed.one(folder, '*_all.ipk')
