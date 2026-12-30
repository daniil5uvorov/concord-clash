"""Stage the universal packages and sign the opkg index with an offline key."""
import argparse
import gzip
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile

from package import tar

BASE = 'https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed'
NAME = 'luci-app-concord-clash'


def one(folder, pattern):
    entries = list(folder.glob(pattern))
    if len(entries) != 1:
        raise ValueError(f'Expected exactly one {pattern} in {folder}')
    return entries[0]


def index(package, control):
    contents = package.read_bytes()
    text = (control.rstrip() + f'\nFilename: {package.name}\nSize: {len(contents)}\n'
            f'SHA256sum: {hashlib.sha256(contents).hexdigest()}\n\n')
    raw = text.encode()
    # Follow the padding used in OpenWrt's package/Makefile for usign.
    if (64 + len(raw)) % 128 in (110, 111):
        raw += b'\n\n'
    (package.parent / 'Packages').write_bytes(raw)
    (package.parent / 'Packages.gz').write_bytes(gzip.compress(raw, mtime=0))


def bootstrap(dest, key, fingerprint):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        keys = root / 'etc/opkg/keys'
        keys.mkdir(parents=True)
        shutil.copyfile(key, keys / fingerprint)
        (keys.parent / 'concord-clash.conf').write_text(f'src/gz concord_clash {BASE}/opkg\n')
        (root / 'control').write_text(
            'Package: concord-clash-feed\nVersion: 1.0.0-r1\nArchitecture: all\n'
            'Section: admin\nMaintainer: Concord Clash\n'
            'Description: Trust the third-party Concord Clash signing key and enable its package feed\n')
        (root / 'debian-binary').write_text('2.0\n')
        tar(root / 'control.tar.gz', root, ['control'])
        tar(root / 'data.tar.gz', root, ['etc'])
        tar(dest / 'concord-clash-feed.ipk', root, ['debian-binary', 'control.tar.gz', 'data.tar.gz'])


def update_manifest(ipk, version):
    """Bind the IPK and the complete core catalog to the same signed release."""
    with tarfile.open(ipk) as archive:
        with tarfile.open(fileobj=archive.extractfile('./data.tar.gz')) as payload:
            catalog = payload.extractfile('./opt/concord-clash/catalog').read()
    if not catalog or len(catalog) > 32768 or not catalog.endswith(b'\n'):
        raise ValueError('Invalid update catalog')
    digest = hashlib.sha256(ipk.read_bytes()).hexdigest()
    header = f'concord-clash-updates-v1 {version} {digest}\n'.encode()
    return header + catalog


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('release', type=Path)
    parser.add_argument('stage', type=Path)
    parser.add_argument('keys', type=Path)
    args = parser.parse_args()
    ipk = one(args.release, NAME + '_*_all.ipk')
    version = ipk.name[len(NAME)+1:-len('_all.ipk')]
    if not re.fullmatch(r'\d+\.\d+\.\d+-r\d+', version):
        parser.error('Invalid package version')
    apk = one(args.release, NAME + '-*.noarch.apk')
    if apk.name != f'{NAME}-{version}.noarch.apk':
        parser.error('IPK and APK versions differ')
    sums = (args.release / 'SHA256SUMS').read_text().splitlines()
    for package in (ipk, apk):
        if f'{hashlib.sha256(package.read_bytes()).hexdigest()}  {package.name}' not in sums:
            parser.error(f'Release checksum mismatch for {package.name}')
    stage = args.stage
    opkg = stage / 'opkg'
    opkg.mkdir(parents=True)
    (stage / 'apk').mkdir()
    shutil.copyfile(apk, stage / 'apk' / f'{NAME}-{version}.apk')
    shutil.copyfile(ipk, opkg / ipk.name)
    with tarfile.open(ipk) as archive:
        with tarfile.open(fileobj=archive.extractfile('./control.tar.gz')) as metadata:
            control = metadata.extractfile('./control').read().decode()
    index(opkg / ipk.name, control)
    usign = os.getenv('USIGN', 'usign')
    key = args.keys / 'opkg.pub'
    fingerprint = subprocess.check_output([usign, '-F', '-p', key], text=True).strip()
    if not re.fullmatch('[a-f0-9]{16}', fingerprint):
        parser.error('Invalid opkg fingerprint')
    subprocess.run([usign, '-S', '-s', args.keys / 'opkg.key', '-m', opkg / 'Packages'], check=True)
    subprocess.run([usign, '-V', '-p', key, '-m', opkg / 'Packages'], check=True)
    manifest = opkg / 'updates'
    manifest.write_bytes(update_manifest(ipk, version))
    subprocess.run([usign, '-S', '-s', args.keys / 'opkg.key', '-m', manifest], check=True)
    subprocess.run([usign, '-V', '-p', key, '-m', manifest], check=True)
    shutil.copyfile(key, stage / 'opkg.pub')
    shutil.copyfile(args.keys / 'apk.pem', stage / 'apk.pem')
    bootstrap(stage, key, fingerprint)
    (stage / 'concord-clash.list').write_text(f'{BASE}/apk/packages.adb\n')


if __name__ == '__main__':
    main()
