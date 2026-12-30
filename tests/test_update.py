import hashlib
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'packaging'))
import update
import release


class Update(unittest.TestCase):
    def setUp(self):
        self.catalog = release.CATALOG.read_bytes()
        self.tag = self.catalog.decode().splitlines()[0].split('/')[-2]
        self.assets = {'catalog.txt': ('sha256:' + hashlib.sha256(self.catalog).hexdigest(), len(self.catalog))}
        for size, digest, url in release.checked_catalog().values():
            self.assets[url.split('/')[-1]] = ('sha256:' + digest, size)

    def test_validate(self):
        self.assertEqual(update.validate(self.catalog,self.tag,self.assets),18)
        for tag in ['v1.0.0-rc', 'v1.2.3', 'main']:
            with self.assertRaises(ValueError):
                update.validate(self.catalog,tag,self.assets)
        with self.assertRaises(ValueError):
            update.validate(self.catalog + b' ',self.tag,self.assets)

    def test_reject_incomplete_or_corrupt_assets(self):
        name = next(key for key in self.assets if key.startswith('concord-'))
        self.assets[name] = ('sha256:' + '0'*64, 10)
        with self.assertRaises(ValueError):
            update.validate(self.catalog,self.tag,self.assets)
        del self.assets[name]
        with self.assertRaises(ValueError):
            update.validate(self.catalog,self.tag,self.assets)

    def test_version(self):
        self.assertGreater(update.version('v0.10.0'),update.version('v0.9.9'))
        self.assertEqual(update.bump('v0.1.9'), 'v0.1.10')
