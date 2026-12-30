from pathlib import Path
import tempfile
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'packaging'))
import release


class Matrix(unittest.TestCase):
    def test_pinned_release(self):
        if not release.CATALOG.exists():
            self.skipTest("development checkout without a release")
        rows = release.checked_catalog()
        self.assertEqual(len(rows),18)
        self.assertEqual(len(set(x[2] for x in rows.values())),18)

    def test_categories(self):
        self.assertEqual(list(release.profiles),['popular','extended','full'])
        self.assertEqual([len(x.split(',')) for x in release.profiles.values()],[5,10,20])
        for flags in release.profiles.values():
            self.assertIn('vless',flags.split(','))
        self.assertEqual(sum(map(len,release.TARGETS.values())),15)

    def test_incomplete_or_untrusted_catalog(self):
        with tempfile.TemporaryDirectory() as work:
            catalog = Path(work)/'catalog'
            with patch.object(release,'CATALOG',catalog):
                for text in ['', 'aarch64 vless upx 100 ' + '0'*64 + ' https://example.org/v1.2.3/concord-aarch64-popular-upx']:
                    catalog.write_text(text)
                    with self.assertRaises(ValueError):
                        release.checked_catalog()
