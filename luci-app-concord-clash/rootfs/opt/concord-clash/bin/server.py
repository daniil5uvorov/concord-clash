"""Run over authenticated SSH on the user's own systemd host. No pip dependencies."""
import base64
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import socket
import subprocess as sp
import sys
import tempfile
import time
import urllib.request
import uuid

ROOT = Path('/opt/concord-clash-server')
SERVICE = 'concord-clash-server.service'
UNIT = Path('/etc/systemd/system') / SERVICE


HOP_SIZE = 32


def plan(bundle, saved=None):
    types = ['vless', 'hysteria2', 'anytls', 'ss', 'tuic', 'mieru', 'trojan', 'vmess', 'snell']
    count = {'popular': 3, 'extended': 6, 'full': 9}.get(bundle)
    if not count or (saved is not None and (not isinstance(saved, list) or len(saved) != count)):
        raise ValueError('ports')
    used = set()
    result = []
    for i, kind in enumerate(types[:count]):
        size = HOP_SIZE if kind == 'hysteria2' else 1
        proto = 'udp' if kind in ('tuic', 'hysteria2') else 'tcp'
        for _ in range(128):
            # Stay below the usual Linux ephemeral range for the redirected ports.
            limit = 32768 if size > 1 else 65536
            start = saved[i] if saved is not None else 1024 + secrets.randbelow(limit-1024-size+1)
            if type(start) is not int or start < 1024 or start+size > 65536:
                raise ValueError('ports')
            block = range(start, start+size)
            if not used.isdisjoint(block):
                if saved is not None:
                    raise ValueError('overlap')
                continue
            if saved is None:
                try:
                    check_ports((kind, p, proto) for p in block)
                except OSError:
                    continue
            used.update(block)
            result.append((kind, start, proto))
            break
        else:
            raise ValueError('ports')
    return result


def redirect(ports, action):
    port = ports[1][1]
    return (f'/usr/sbin/iptables -w 5 -t nat -{action} PREROUTING -p udp -m addrtype --dst-type LOCAL '
            f'--dport {port+1}:{port+HOP_SIZE-1} -m comment --comment concord-clash-hy2 '
            f'-j REDIRECT --to-ports {port}')


def openssl(*args, data=None):
    return sp.check_output(['openssl', *args], input=data, stderr=sp.DEVNULL, timeout=15)


def generate(folder, ports, domain):
    # The private keys never leave this server.
    key = openssl('genpkey', '-algorithm', 'X25519')
    def url64(der):
        return base64.urlsafe_b64encode(der[-32:]).decode().rstrip('=')
    public = url64(openssl('pkey', '-pubout', '-outform', 'DER', data=key))
    private = url64(openssl('pkey', '-outform', 'DER', data=key))
    cert = str(folder / 'server.crt')
    openssl('req', '-new', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
            '-nodes', '-days', '825', '-subj', '/CN='+domain, '-addext', 'subjectAltName=DNS:'+domain,
            '-keyout', str(folder / 'server.key'), '-out', cert)
    fingerprint = hashlib.sha256(openssl('x509', '-in', cert, '-outform', 'DER')).hexdigest()
    tls = {'certificate': 'server.crt', 'private-key': 'server.key'}
    access = dict(ports=[p for _,p,_ in ports], public=public, short=secrets.token_hex(8), path=secrets.token_hex(12),
                  fingerprint=fingerprint, uuid=str(uuid.uuid4()), vmid=str(uuid.uuid4()))
    listeners = []
    for kind, port, _ in ports:
        node = dict(name='cc-'+kind, type=kind, listen='0.0.0.0', port=port)
        password = secrets.token_hex(24)
        if kind in ('anytls', 'hysteria2', 'tuic', 'trojan', 'vmess'):
            node.update(tls)
        if kind not in ('vless', 'vmess'):
            access[kind] = password
        if kind == 'vless':
            node['users'] = [dict(username='router', uuid=access['uuid'])]
            node['reality-config'] = {'dest':'127.0.0.1:'+str(ports[2][1]), 'server-names':[domain], 'short-id':[access['short']],
                                      'private-key':private, 'proxy':'DIRECT'}
            node['xhttp-config'] = dict(path='/'+access['path'], host=domain, mode='stream-one')
        elif kind == 'ss':
            node.update(type='shadowsocks', cipher='aes-256-gcm', password=password, udp=True)
        elif kind == 'tuic':
            node.update(users={access['uuid']:password})
        elif kind == 'trojan':
            node.update(users=[dict(username='router', password=password)])
        elif kind == 'vmess':
            node.update(users=[dict(username='router', uuid=access['vmid'], alterId=0)])
        elif kind == 'snell':
            node.update(version=4, psk=password, udp=True)
        else:
            node.update(users={'router':password})
            if kind == 'mieru':
                node['transport'] = 'TCP'
        listeners.append(node)
    blocked = ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
               '172.16.0.0/12','192.168.0.0/16','224.0.0.0/4','::1/128','fc00::/7','fe80::/10']
    rules = ['IP-CIDR,'+net+',REJECT' for net in blocked] + ['MATCH,DIRECT']
    return {'log-level':'warning', 'listeners':listeners, 'rules':rules}, access


def check_domain(domain, host):
    if not re.fullmatch(r'(?=.{1,64}$)(?:[A-Za-z0-9][A-Za-z0-9-]{0,62}\.)+[A-Za-z]{2,63}', domain):
        raise ValueError()
    def addresses(name):
        return {entry[4][0] for entry in socket.getaddrinfo(name, None, socket.AF_INET, socket.SOCK_STREAM)}
    expected = addresses(host)
    if len(expected)!=1 or addresses(domain)!=expected:
        raise ValueError()


def check_ports(ports):
    for kind, port, transport in ports:
        for proto in (['tcp', 'udp'] if kind == 'ss' else [transport]):
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM if proto=='udp' else socket.SOCK_STREAM) as s:
                s.bind(('0.0.0.0', port))


def fetch(dest, url, expected):
    if not re.fullmatch(r'https://github.com/daniil5uvorov/concord-openwrt/releases/download/v[0-9.]+/concord-(aarch64|x86_64)-(popular|extended|full)-raw', url):
        raise ValueError()
    with urllib.request.urlopen(url,timeout=60) as response, dest.open('xb') as f:
        digest = hashlib.sha256()
        for block in iter(lambda: response.read(262144), b''):
            if f.tell()+len(block) > 100*1024*1024:
                raise ValueError()
            digest.update(block)
            f.write(block)
    if digest.hexdigest() != expected:
        raise ValueError()
    dest.chmod(0o755)


def unit(ports):
    lines = ['[Unit]', 'Description=Concord Clash server', 'After=network-online.target',
             '[Service]', 'DynamicUser=yes', 'NoNewPrivileges=yes', 'ProtectSystem=strict',
             'PrivateTmp=yes', 'ProtectHome=yes', 'UMask=0077', 'Restart=on-failure',
             'RuntimeDirectory=concord-clash-server', 'WorkingDirectory=/run/concord-clash-server']
    # Only the two iptables operations run as root. The core stays unprivileged.
    lines.extend([f"ExecStartPre=+/bin/sh -ec '{redirect(ports, 'C')} 2>/dev/null || {redirect(ports, 'A')}'",
                  f"ExecStopPost=+{redirect(ports, 'D')}"])
    for name in ('config.yaml', 'server.key', 'server.crt'):
        lines.extend([f'LoadCredential={name}:{ROOT}/{name}', f'ExecStartPre=/bin/cp %d/{name} ./{name}'])
    return '\n'.join(lines + [f'ExecStart={ROOT}/concord run -d /run/concord-clash-server',
                              '[Install]', 'WantedBy=multi-user.target', ''])


def system(*args):
    return sp.run(['systemctl', *args], stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=35).returncode == 0


def ready(ports):
    if not system('is-active', SERVICE):
        return False
    pid = sp.check_output(['systemctl','show','-p','MainPID','--value',SERVICE],text=True).strip()
    sockets = sp.check_output(['ss','-Hlnptu'],text=True).splitlines()
    if sp.run(redirect(ports, 'C').split(), stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=10).returncode:
        return False
    expected = [(port, proto) for kind,port,proto in ports]
    expected.extend((port, 'udp') for kind,port,_ in ports if kind=='ss')
    return all(any(line.startswith(proto) and f':{port} ' in line and f'pid={pid},' in line
                   for line in sockets) for port,proto in expected)


def supported_os(text):
    release = dict(line.split('=',1) for line in text.splitlines() if '=' in line)
    return release.get('VERSION_ID','').strip('"') in {
        'debian': ('12', '13'), 'ubuntu': ('22.04', '24.04', '26.04')
    }.get(release.get('ID','').strip('"'), ())


def install(bundle, domain, host, builds):
    global stage
    os.umask(0o077)
    stage = 'platform'
    if not supported_os(Path('/etc/os-release').read_text()):
        raise ValueError()
    arch = platform.machine()
    if os.geteuid() or not Path('/run/systemd/system').exists() or arch not in builds:
        raise ValueError()
    if not all(shutil.which(x) for x in ('openssl','systemctl','ss')):
        raise ValueError()
    info = dict(bundle=bundle, domain=domain)
    stage = 'domain'
    check_domain(domain, host)
    stage = 'existing'
    if ROOT.exists() or UNIT.exists() or UNIT.is_symlink() or ROOT.is_symlink():
        if ROOT.is_symlink() or UNIT.is_symlink():
            raise ValueError()
        state = json.loads((ROOT/'state.json').read_text())
        ports = plan(bundle, state['access']['ports'])
        if UNIT.read_text()!=unit(ports) or state['settings'] != info or not ready(ports):
            raise ValueError()
        return state['access']
    stage = 'ports'
    ports = plan(bundle)
    stage = 'redirect'
    sp.check_call(['/usr/sbin/iptables','-w','5','-t','nat','-S','PREROUTING'],
                  stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=10)
    stage = 'space'
    ROOT.parent.mkdir(exist_ok=True)
    if shutil.disk_usage(ROOT.parent).free < 110*1024*1024:
        raise ValueError()
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as tmp:
        folder = Path(tmp)
        stage = 'download'
        binary = folder/'concord'
        fetch(binary, *builds[arch])
        stage = 'config'
        config, access = generate(folder, ports, domain)
        (folder/'config.yaml').write_text(json.dumps(config))
        (folder/'state.json').write_text(json.dumps(dict(settings=info,access=access)))
        report = sp.check_output([binary,'-t','-c',folder/'config.yaml'],cwd=folder,stderr=sp.DEVNULL,timeout=20)
        if json.loads(report)['warnings']:
            raise ValueError()
        stage = 'start'
        folder.chmod(0o711)
        folder.rename(ROOT)
        created = False
        try:
            with UNIT.open('x') as out:
                created = True
                out.write(unit(ports))
            UNIT.chmod(0o644)
            if not system('daemon-reload') or not system('enable','--now',SERVICE):
                raise ValueError()
            for _ in range(20):
                time.sleep(0.5)
                if ready(ports):
                    return access
            raise ValueError()
        except BaseException:
            if created:
                system('disable','--now',SERVICE)
                UNIT.unlink()
                system('daemon-reload')
            shutil.rmtree(ROOT)
            raise


if __name__ == '__main__':
    import fcntl
    stage = 'platform'
    try:
        lock = open('/run/concord-clash-server.setup.lock', 'a')
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        # Arguments come from a fixed, validated header on SSH stdin.
        print(json.dumps(install(**request)))
    except Exception:
        print('CC_ERROR_'+stage)
        sys.exit(1)
