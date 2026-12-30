"""Bundle only catalog-pinned starter binaries, never keys or local private caches."""
from pathlib import Path
import argparse
import hashlib
import re
import subprocess
import sys
import tempfile

from package import NAME, STARTER

CATALOG = Path(NAME) / "rootfs/opt/concord-clash/catalog"
TARGETS = {
    "aarch64": ["aarch64_generic", "aarch64_cortex-a53", "aarch64_cortex-a72", "aarch64_cortex-a76"],
    "x86_64": ["x86_64"],
}
SOURCE = "https://github.com/daniil5uvorov/concord-openwrt/releases/download"


def checked_catalog():
    records = {}
    versions = set()
    for line in CATALOG.read_text().splitlines():
        arch, protocols, packing, size, digest, url = line.split()
        tag, filename = url.split("/")[-2:]
        versions.add(tag)
        if (not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tag)
                or url != f"{SOURCE}/{tag}/{filename}"
                or not re.fullmatch(r"concord-[a-z0-9_-]+", filename)
                or not filename.startswith(f"concord-{arch}-")
                or not filename.endswith(f"-{packing}")
                or not re.fullmatch("[0-9a-f]{64}", digest)
                or not 0 < int(size) < 100_000_000
                or (arch, protocols, packing) in records):
            raise ValueError(f"invalid core catalog entry for {arch} {protocols}")
        records[arch, protocols, packing] = int(size), digest, url
    if len(versions) != 1 or len(records) != 92:
        raise ValueError("incomplete or mixed release")
    return records


def bundle(fmt, *args):
    subprocess.run([sys.executable, "packaging/package.py", fmt, *args], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("format", choices=["apk", "ipk"])
    parser.add_argument("--cores", type=Path, help="directory with downloaded release assets")
    args = parser.parse_args()
    records = checked_catalog()
    bundle(args.format)
    for arch, firmware in TARGETS.items():
        size, digest, url = records[arch, STARTER, "upx"]
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work)
            core = folder / "concord"
            if args.cores:
                core.write_bytes((args.cores / url.split("/")[-1]).read_bytes())
            else:
                subprocess.run(["curl", "--proto", "=https", "-fsSL", "--retry", "4", "-o", core, url], check=True)
            if core.stat().st_size != size or hashlib.sha256(core.read_bytes()).hexdigest() != digest:
                raise ValueError(f"invalid binary for {arch}")
            core.chmod(0o755)
            (folder / "manifest").write_text(f"v1-75f4014f32e1/{arch}/{STARTER}/upx {size} {digest}\n")
            for target in firmware:
                bundle(args.format, "--arch", target, "--starter", folder)


if __name__ == "__main__":
    main()
