"""Build OpenWrt packages from the LuCI tree, with an optional starter core."""
import argparse
import os
import re
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

NAME = "luci-app-concord-clash"
VERSION = os.environ.get("PACKAGE_VERSION", "0.1.0") + "-r1"
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+-r1", VERSION):
    raise ValueError("expected X.Y.Z")
DEPENDS = "luci-base rpcd-mod-file curl ca-bundle usign ip-full kmod-nft-tproxy jsonfilter"
STARTER = "hysteria2,ss,trojan,vless,vmess"
OUT = Path("dist").resolve()


def ownership(info):
    info.uid = info.gid = 0
    info.uname = info.gname = "root"
    info.mtime = 0
    return info


def tar(dest, root, names):
    with tarfile.open(dest, "w:gz", format=tarfile.GNU_FORMAT) as archive:
        for name in names:
            archive.add(root / name, "./" + name, filter=ownership)


def ipk(temp, root, arch):
    size = sum(p.stat().st_size for p in root.rglob("*") if p.is_file())
    control = temp / "control"
    control.mkdir()
    (control / "control").write_text(
        f"Package: {NAME}\nVersion: {VERSION}\nArchitecture: {arch}\n"
        f"Depends: {', '.join(DEPENDS.split())}\nInstalled-Size: {size}\n"
        "Section: luci\nMaintainer: Concord Clash\n"
        "Description: LuCI wizard for Concord and MetaCubeXD\n")
    for script in ("postinst", "prerm"):
        shutil.copy("packaging/" + script, control)
    (temp / "debian-binary").write_text("2.0\n")
    tar(temp / "control.tar.gz", control, ["control", "postinst", "prerm"])
    tar(temp / "data.tar.gz", root, sorted(p.name for p in root.iterdir()))
    tar(OUT / f"{NAME}_{VERSION}_{arch}.ipk", temp, ["debian-binary", "control.tar.gz", "data.tar.gz"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("format", choices=["apk", "ipk"])
    parser.add_argument("--arch", help="DISTRIB_ARCH, e.g. aarch64_cortex-a53")
    parser.add_argument("--starter", type=Path, help="path to signed-cache starter UPX directory")
    parser.add_argument("--catalog", type=Path, help="trusted core catalog for this release")
    args = parser.parse_args()
    if bool(args.arch) != bool(args.starter):
        parser.error("--arch and --starter must be supplied together")
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        temp = Path(work)
        root = temp / NAME / "rootfs"
        shutil.copytree(Path(NAME) / "rootfs", root)
        home = root / "opt/concord-clash"
        home.chmod(0o700)
        if args.catalog:
            shutil.copyfile(args.catalog, home / "catalog")
        if args.starter:
            src = args.starter
            import hashlib
            if not re.fullmatch("aarch64_[a-z0-9_-]+|x86_64",args.arch):
                parser.error("unsupported firmware")
            target = args.arch.split("_")[0] if args.arch.startswith("aarch64") else "x86_64"
            binary = (src / "concord").read_bytes()
            machine = b"\xb7\x00" if target == "aarch64" else b"\x3e\x00"
            if binary[:6] != b"\x7fELF\x02\x01" or binary[18:20] != machine:
                parser.error("wrong ELF architecture")
            key, size, digest = (src / "manifest").read_text().split()
            if key != f"v1-75f4014f32e1/{target}/{STARTER}/upx" or int(size) != len(binary) or hashlib.sha256(binary).hexdigest() != digest:
                parser.error("incorrect starter manifest")
            shutil.copy(src / "concord", home / "bin/concord")
            (home / "build").write_text(STARTER + " upx\n")
        if args.format == "ipk":
            ipk(temp, root, args.arch or "all")
        else:
            if os.getuid() != 0:
                parser.error("run APK packaging as root in a disposable Linux container to set file ownership")
            shutil.copytree("packaging", temp / "packaging")
            (temp / "dist").symlink_to(OUT)
            subprocess.run(["sh", "packaging/make-apk.sh", args.arch or "noarch"], cwd=temp, check=True)


if __name__ == "__main__":
    main()
