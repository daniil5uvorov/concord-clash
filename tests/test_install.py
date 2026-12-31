"""Run the actual shell installer against a temporary catalog, without a router."""
from pathlib import Path
import hashlib
import subprocess
import tempfile
import unittest


class Install(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        helper = Path('luci-app-concord-clash/rootfs/usr/libexec/concord-clash').read_text()
        mock = """
base=$PWD
home=$PWD
core=$base/concord
arch=$1
available=$2
shift 2
df() { echo "device 0 0 $available 0% /"; }
curl() {
    for last do :; done
    cp "${last##*/}" "$core.new"
}
validate() { :; }
check_arch() { :; }
healthy() { return 1; }
flock() { :; }
"""
        self.assertIn('. /opt/concord-clash/bin/common', helper)
        (self.root / 'install').write_text(helper.replace('. /opt/concord-clash/bin/common', mock))
        (self.root / 'bin').mkdir()
        (self.root / 'bin/updates').write_bytes(Path('luci-app-concord-clash/rootfs/opt/concord-clash/bin/updates').read_bytes())
        lines = []
        for arch, packing, size in [('aarch64','raw',2049), ('aarch64','upx',1024), ('armv7','upx',1000)]:
            file = f'concord-{arch}-popular-{packing}'
            data = b'x' * size
            (self.root / file).write_bytes(data)
            url = f'https://github.com/daniil5uvorov/concord-openwrt/releases/download/v1/{file}'
            lines.append(f'{arch} vless {packing} {size} {hashlib.sha256(data).hexdigest()} {url}')
        (self.root / 'catalog').write_text('\n'.join(reversed(lines)) + '\n')

    def install(self, free, *packing, arch='aarch64', success=True):
        result = subprocess.run(['sh','install',arch,str(free),'install','popular',*packing],
                                cwd=self.root, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stderr)
        if success:
            return (self.root / 'build').read_text().strip()

    def test_auto_and_explicit(self):
        self.assertEqual(self.install(1027), 'popular raw')
        self.assertEqual(self.install(1026, 'auto'), 'popular upx')
        self.assertEqual(self.install(1027, 'upx'), 'popular upx')
        self.assertEqual(self.install(1027, 'raw'), 'popular raw')
        self.assertEqual(self.install(1027, arch='armv7'), 'popular upx')

    def test_failed_install_keeps_old_binary(self):
        self.install(1025, 'upx')
        self.install(1024, success=False)
        self.install(1026, 'raw', success=False)
        self.install(1027, 'raw', arch='armv7', success=False)
        self.install(1027, '*', success=False)
        self.assertEqual((self.root / 'concord').stat().st_size, 1024)
        self.assertEqual((self.root / 'build').read_text(), 'popular upx\n')

    def test_failed_restart_restores_core_and_bundle(self):
        self.install(1027, 'raw')
        src = self.root / 'install'
        src.write_text(src.read_text().replace('case "${1:-}" in', """
healthy() { return 0; }
halt() { :; }
wait_start() { return 1; }
svc=true
case "${1:-}" in"""))
        self.install(1027, 'upx', success=False)
        self.assertEqual((self.root / 'concord').stat().st_size, 2049)
        self.assertEqual((self.root / 'build').read_text(), 'popular raw\n')

    def constrained(self, startup="return 0", memory=32000):
        self.install(1027, 'upx')
        src = self.root / 'install'
        hooks = """
storage_budget() { reclaim=4; ram=%s; tmp_free=32000; }
curl() {
    while [ "$1" != -o ]; do shift; done
    cp "${3##*/}" "$2"
}
healthy() { return 0; }
compact_ui() { return 1; }
sync() { :; }
halt() { touch paused; }
sleep() { :; }
unpack_dashboard() { :; }
wait_start() { %s; }
""" % (memory,startup)
        src.write_text(src.read_text().replace('case "${1:-}" in', hooks+'case "${1:-}" in'))

    def test_ram_staging_when_only_one_core_fits(self):
        self.constrained()
        self.assertEqual(self.install(1024, 'raw'), 'popular raw')
        self.assertEqual((self.root/'concord').stat().st_size,2049)
        self.assertFalse(list(self.root.glob('core.??????')))

    def test_ram_startup_rollback(self):
        self.constrained('return 1')
        self.install(1024, 'raw', success=False)
        self.assertEqual((self.root/'concord').stat().st_size,1024)
        self.assertEqual((self.root/'build').read_text(),'popular upx\n')
        self.assertFalse(list(self.root.glob('core.??????')))

    def test_recheck_after_stopping_upx(self):
        self.constrained(memory='1; if [ -f paused ]; then ram=32000; fi')
        self.assertEqual(self.install(1024, 'raw'), 'popular raw')
        self.assertTrue((self.root/'paused').exists())

    def test_low_ram_refuses_before_swap(self):
        self.constrained(memory=1)
        self.install(1024, 'raw', success=False)
        self.assertEqual((self.root/'concord').stat().st_size,1024)

    def test_identical_managed_binary_skips_restart(self):
        self.constrained()
        self.assertEqual(self.install(1024, 'upx'), 'popular upx')
        self.assertFalse((self.root/'paused').exists())

    def test_compact_restart_fetches_verified_previous_on_failure(self):
        self.constrained('if [ -d "$stage" ] && [ ! -e "$stage/previous" ]; then touch released; fi; return 1')
        src=self.root/'install'
        src.write_text(src.read_text().replace('halt() { touch paused;', '''
compact_ui() { return 0; }
core_tag() { echo v1.2.3; }
halt() { touch paused;'''))
        (self.root/'concord').write_bytes(b'x'*2049)
        (self.root/'build').write_text('popular raw\n')
        self.install(1024, 'upx', success=False)
        self.assertTrue((self.root/'released').exists())
        self.assertEqual((self.root/'concord').read_bytes(),b'x'*2049)
        self.assertEqual((self.root/'build').read_text(),'popular raw\n')
        self.assertFalse(list(self.root.glob('core.??????')))

    def test_bad_rollback_download_never_replaces_validated_file(self):
        self.constrained('return 1')
        src=self.root/'install'
        src.write_text(src.read_text().replace('compact_ui() { return 1; }', '''
compact_ui() { return 0; }
core_tag() { echo v1.2.3; }
'''))
        (self.root/'concord').write_bytes(b'old')
        (self.root/'build').write_text('popular raw\n')
        self.install(1024, 'upx', success=False)
        self.assertEqual((self.root/'concord').read_bytes(),b'x'*1024)
        self.assertEqual((self.root/'build').read_text(),'popular upx\n')
        self.assertFalse(list(self.root.glob('core.??????')))
