"""Check the signed updater without router access, private keys or network requests."""
import hashlib
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT=Path("luci-app-concord-clash/rootfs/opt/concord-clash")


class Updates(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.src=(ROOT/'bin/updates').read_text()
        self.asset='https://github.com/daniil5uvorov/concord-openwrt/releases/download'
        self.sha=hashlib.sha256(b'core').hexdigest()
        self.catalog=f'aarch64 vless raw 4 {self.sha} {self.asset}/v0.1.3/concord-aarch64-popular-raw\n'
        (self.root/'catalog').write_text(self.catalog)
        (self.root/'concord').write_bytes(b'core')
        (self.root/'build').write_text('popular raw\n')
        (self.root/'helper').write_text('''
set -eu
base=$PWD
home=$PWD
arch=aarch64
core=$base/concord
fail() { echo "$*" >&2; exit 1; }
note() { :; }
'''+self.src+'''
installed_app() { echo 0.1.9-r1; }
case "$1" in
 newer) newer "$2" "$3" ;;
 check) inspect_updates "$PWD/test-catalog" "$2" ;;
 current) local_versions ;;
esac
''')

    def cmd(self,*args,ok=True):
        result=subprocess.run(['sh','helper',*args],capture_output=True,text=True,cwd=self.root)
        self.assertEqual(result.returncode==0,ok,result.stderr)
        return result.stdout.strip()

    def test_numeric_version_order_and_revisions(self):
        self.cmd('newer','v0.1.10','v0.1.9')
        self.cmd('newer','0.2.0-r1','0.1.9-r23')
        self.cmd('newer','0.1.9-r2','0.1.9-r1')
        self.cmd('newer','0.1.9-r1','0.1.9-r1',ok=False)
        self.cmd('newer','v0.1.9','v0.1.10',ok=False)

    def test_current_core_requires_digest_match(self):
        self.assertIn('v0.1.3',self.cmd('current'))
        (self.root/'concord').write_bytes(b'edit')
        self.assertNotIn('v0.1.3',self.cmd('current'))

    def test_do_not_downgrade(self):
        (self.root/'test-catalog').write_text(self.catalog.replace('v0.1.3','v0.1.2'))
        self.cmd('check','0.1.10-r1',ok=False)
        (self.root/'test-catalog').write_text(self.catalog)
        self.cmd('check','0.1.8-r1',ok=False)

    def test_unmanaged_or_missing_build(self):
        (self.root/'test-catalog').write_text(self.catalog)
        for build in ('popular auto','-x raw','popular raw EXTRA'):
            (self.root/'build').write_text(build+'\n')
            self.cmd('check','0.1.10-r1',ok=False)

    def test_signed_core_catalog_takes_precedence_until_app_catches_up(self):
        (self.root/'catalog.updated').write_text(self.catalog.replace('v0.1.3','v0.1.10'))
        self.assertIn('v0.1.10', self.cmd('current'))
        (self.root/'catalog').write_text(self.catalog.replace('v0.1.3','v0.1.11'))
        self.assertIn('v0.1.11', self.cmd('current'))

    def test_invalid_signature_stops_before_parsing(self):
        (self.root/'updates').write_text('concord-clash-updates-v1 9.0.0-r1 '+self.sha+'\n'+self.catalog)
        result=subprocess.run(['sh','-ec',self.src+'''
work=$PWD
base=$PWD
usign() { return 1; }
fail() { echo "$*" >&2; exit 1; }
verify_updates
'''], cwd=self.root, capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertIn('signature is invalid',result.stderr)
        self.assertEqual((self.root/'catalog').read_text(),self.catalog)

    def test_preserve_starter_when_package_manager_removes_it(self):
        subprocess.run(['sh','-ec',self.src+'''
base=$PWD
core=$base/concord
current_core=v0.1.3
preserve_core
rm concord build
restore_core
'''],cwd=self.root,check=True)
        self.assertEqual((self.root/'concord').read_bytes(), b'core')
        self.assertEqual((self.root/'build').read_text(),'popular raw\n')
        self.assertEqual((self.root/'core.version').read_text(),'v0.1.3 '+self.sha+'\n')

    def test_signature_mismatch_retries_a_fresh_pair(self):
        manifest='concord-clash-updates-v1 0.4.0-r1 '+self.sha+'\n'+self.catalog
        (self.root/'signed').write_text(manifest)
        result=subprocess.run(['sh','-ec',self.src+'''
work=$PWD
base=$PWD
fail() { echo "$*" >&2; exit 1; }
download_update() {
    echo "$1" >> requests
    case "$1" in
        opkg/updates) echo stale >"$2" ;;
        *) cp signed "$2" ;;
    esac
}
usign() { cmp -s updates updates.sig; }
fetch_updates
'''], cwd=self.root, capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr)
        requests=(self.root/'requests').read_text().splitlines()
        self.assertEqual(len(requests),4)
        self.assertEqual(requests[2].split('?')[1],requests[3].split('?')[1])
        self.assertEqual((self.root/'catalog').read_text(),self.catalog)

    def test_tight_flash_keeps_dashboard_on_failed_opkg_upgrade(self):
        (self.root/'ui.tar.gz').write_text('previous dashboard')
        result=subprocess.run(['sh','-ec',self.src+'''
base=$PWD
work=$PWD
package=test
core=$base/concord
current_core=""
next_app=1.0.0-r1
ipk_sha=$(sha256sum concord | cut -d' ' -f1)
note() { :; }
download_update() { cp concord "$2"; }
free_kb() { echo 2400; }
compact_ui() { return 1; }
opkg() { test ! -f ui.tar.gz && touch attempted; return 1; }
fail() { echo "$*" >&2; exit 1; }
update_app
'''], cwd=self.root, capture_output=True,text=True)
        self.assertNotEqual(result.returncode,0)
        self.assertTrue((self.root/'attempted').exists(), result.stderr)
        self.assertEqual((self.root/'ui.tar.gz').read_text(),'previous dashboard')
        self.assertEqual((self.root/'concord').read_bytes(),b'core')

    def test_interrupted_upgrade_restores_only_its_own_backup(self):
        for already_exists in (False, True):
            with self.subTest(already_exists=already_exists):
                if already_exists:
                    (self.root/'concord.keep').write_text('previous rescue')
                result=subprocess.run(['sh','-ec',self.src+'''
base=$PWD
work=$PWD
core=$base/concord
package=test
current_core=""
next_app=1.0.0-r1
ipk_sha=$(sha256sum concord | cut -d' ' -f1)
note() { :; }
download_update() { cp concord "$2"; }
free_kb() { echo 6000; }
compact_ui() { return 1; }
opkg() { rm concord build; exit 23; }
fail() { exit 1; }
update_app
'''], cwd=self.root, capture_output=True,text=True)
                self.assertEqual(result.returncode,1 if already_exists else 23,result.stderr)
                self.assertEqual((self.root/'concord').read_bytes(),b'core')
                self.assertEqual((self.root/'build').read_text(),'popular raw\n')
                self.assertFalse((self.root/'build.keep').exists())
                if already_exists:
                    self.assertEqual((self.root/'concord.keep').read_text(),'previous rescue')
                else:
                    self.assertFalse((self.root/'concord.keep').exists())
