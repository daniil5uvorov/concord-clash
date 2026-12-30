"""Advance LuCI only after the stable OpenWrt core release is complete."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import release

CORE = 'daniil5uvorov/concord-openwrt'
APP = 'daniil5uvorov/concord-clash'


def version(tag):
    if not re.fullmatch(r'v\d+\.\d+\.\d+', tag):
        raise ValueError(f'not a stable version: {tag!r}')
    return tuple(map(int, tag[1:].split('.')))


def bump(tag):
    major, minor, patch = version(tag)
    return f'v{major}.{minor}.{patch+1}'


def stable(repo):
    data = json.loads(subprocess.check_output(['gh', 'api', f'repos/{repo}/releases/latest']))
    if data['draft'] or data['prerelease']:
        raise ValueError('not a stable release')
    version(data['tag_name'])
    return data


def verify_file(data, name, assets):
    if assets.get(name) != ('sha256:' + hashlib.sha256(data).hexdigest(), len(data)):
        raise ValueError(f'missing or changed asset: {name}')


def validate(data, tag, assets):
    version(tag)
    verify_file(data, 'catalog.txt', assets)
    records = release.checked_catalog(data.decode())
    for size, digest, url in records.values():
        if not url.startswith(f'{release.SOURCE}/{tag}/'):
            raise ValueError('unexpected catalog release')
        if assets.get(url.split('/')[-1]) != ('sha256:' + digest, size):
            raise ValueError(f'missing or changed binary: {url}')
    return len(records)


def asset(tag, name):
    return subprocess.check_output(['gh','release','download',tag,'-R',CORE,'-p',name,'-O','-'])


def replace_once(path, old, new):
    text = path.read_text()
    if text.count(old) != 1:
        raise ValueError(f'expected one {old} in {path}')
    path.write_text(text.replace(old, new))


def main():
    current = next(iter(release.checked_catalog().values()))[2].split('/')[-2]
    remote = stable(CORE)
    tag = remote['tag_name']
    assets = {item['name']: (item['digest'],item['size']) for item in remote['assets'] if item['state']=='uploaded'}
    if version(tag) < version(current):
        raise ValueError('refusing to downgrade the catalog')
    if tag == current:
        validate(release.CATALOG.read_bytes(),tag,assets)
        print(f'Already tracking {tag}',file=sys.stderr)
        return
    data = asset(tag,'catalog.txt')
    validate(data,tag,assets)
    builder = asset(tag,'core.py')
    verify_file(builder,'core.py',assets)
    sha = re.search(r'^REV = "([a-f0-9]{40})"$',builder.decode(),re.M)[1]
    old = stable(APP)['tag_name']
    target = bump(old)
    print(f'Validated {tag} at {sha} -> LuCI {target}',file=sys.stderr)
    if sys.argv[1:] != ['--apply']:
        return
    replace_once(Path('packaging/package.py'),f'"PACKAGE_VERSION", "{old[1:]}"',f'"PACKAGE_VERSION", "{target[1:]}"')
    replace_once(Path('packaging/make-apk.sh'),f'PACKAGE_VERSION:-{old[1:]}',f'PACKAGE_VERSION:-{target[1:]}')
    replace_once(Path(release.NAME)/'Makefile',f'PKG_VERSION:={old[1:]}\n',f'PKG_VERSION:={target[1:]}\n')
    readme = Path('README.md')
    readme.write_text(re.sub(r'(concord-net/concord/tree/)[a-f0-9]{40}',r'\g<1>'+sha,readme.read_text()))
    release.CATALOG.write_bytes(data)
    print(f'tag={target}')
    print(f'core={tag}')


if __name__ == '__main__':
    main()
