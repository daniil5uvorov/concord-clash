import os
from pathlib import Path
import runpy
import socket
import tempfile
import unittest
from unittest.mock import patch


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = runpy.run_path("luci-app-concord-clash/rootfs/opt/concord-clash/bin/server.py")

    def test_scopes_and_ports(self):
        for bundle, count in [('popular',3), ('extended',6), ('full',9)]:
            plan=self.api['plan'](bundle)
            self.assertEqual(len(plan),count)
            self.assertEqual(len({p for _,p,_ in plan}),count)
            self.assertTrue(all(1024<=p<=65535 for _,p,_ in plan))
            self.assertEqual(plan,self.api['plan'](bundle,[p for _,p,_ in plan]))
        with self.assertRaises(ValueError):
            self.api['plan']('unknown')
        with self.assertRaises(ValueError):
            self.api['plan']('popular',[2345]*3)

    def test_skip_busy_and_duplicates(self):
        with socket.socket() as busy:
            busy.bind(('0.0.0.0',0))
            with patch('secrets.randbelow',side_effect=[busy.getsockname()[1]-1024, 14000,14000,16000,18000]):
                ports=self.api['plan']('popular')
                self.assertEqual([port for _,port,_ in ports],[15024,17024,19024])

    def test_platform_and_dns(self):
        for release in ['ID=ubuntu\nVERSION_ID="24.04"','ID=debian\nVERSION_ID="12"']:
            self.assertTrue(self.api['supported_os'](release))
        self.assertFalse(self.api['supported_os']('ID=fedora\nVERSION_ID=42'))
        with patch('socket.getaddrinfo',return_value=[(0,0,0,0,('192.0.2.1',0))]):
            self.api['check_domain']('192-0-2-1.sslip.io','192.0.2.1')
        with patch('socket.getaddrinfo',side_effect=[[(0,0,0,0,('192.0.2.1',0))],[(0,0,0,0,('192.0.2.2',0))]]):
            with self.assertRaises(ValueError):
                self.api['check_domain']('host.example','192.0.2.1')

    def test_generate(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ,PATH='/opt/homebrew/opt/openssl@3/bin:'+os.environ['PATH']):
            plan=self.api['plan']('full')
            config, receipt = self.api['generate'](Path(d), plan, 'example.org')
            self.assertEqual(len(config['listeners']),9)
            self.assertEqual(receipt['ports'],[n['port'] for n in config['listeners']])
            self.assertEqual(config['listeners'][0]['reality-config']['dest'],'127.0.0.1:'+str(receipt['ports'][2]))
            self.assertNotIn('private-key',str(receipt))
            self.assertFalse(any(k in config for k in ('mixed-port','external-controller')))
            self.assertEqual(len(receipt['fingerprint']),64)

    def test_hopping_range_and_service_cleanup(self):
        plan = self.api['plan']('popular', [15432, 23000, 55555])
        unit = self.api['unit'](plan)
        self.assertIn('--dport 23001:23031', unit)
        self.assertIn('REDIRECT --to-ports 23000', unit)
        self.assertIn('-D PREROUTING', unit)
        self.assertNotIn('-F ', unit)
        self.assertIn('DynamicUser=yes', unit)
        for saved in ([15432, 23000, 23031], [15432, 65505, 55555], [15432, True, 55555]):
            with self.assertRaises(ValueError):
                self.api['plan']('popular', saved)

    def test_hopping_range_skips_busy_interior(self):
        with socket.socket(type=socket.SOCK_DGRAM) as busy:
            busy.bind(('0.0.0.0', 0))
            occupied = busy.getsockname()[1]
            start = min(occupied-1, 65504)
            with patch('secrets.randbelow', side_effect=[10000, start-1024, 17000, 21000]):
                ports = self.api['plan']('popular')
                self.assertEqual(ports[1][1], 18024)


class SshSessionTest(unittest.TestCase):
    def test_session_deadline_and_cleanup(self):
        import subprocess
        source=Path('luci-app-concord-clash/rootfs/opt/concord-clash/bin/server').read_text()
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            sd=root/'server'
            sd.mkdir()
            (sd/'id').write_text('active')
            (root/'uptime').write_text('100.90 10.00\n')
            def run(script):
                return subprocess.run(['sh','-ec','home=$PWD\n'+source.replace('/proc/uptime','uptime')+'''
fail() { echo "$1"; exit 1; }
jsonfilter() { cat "$2"; }
''' +script],cwd=root,capture_output=True,text=True)
            for expiry in ['101','100','99','','malformed']:
                (sd/'expires').write_text(expiry+'\n')
                self.assertEqual(run('server_valid active').returncode==0,expiry=='101')
                self.assertNotEqual(run('server_valid stale').returncode,0)
            (sd/'expires').write_text('100\n')
            secret=root/'server-input'
            secret.write_text('active')
            self.assertEqual(run('server_deploy stale password example.org popular').stdout.strip(),'CC_EXPIRED')
            self.assertTrue(secret.exists())
            self.assertEqual(run('server_deploy active password example.org popular').stdout.strip(),'CC_EXPIRED')
            self.assertFalse(secret.exists())
