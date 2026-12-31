"""Build OpenWrt packages from the LuCI tree, with an optional starter core."""
import argparse
import os
import hashlib
import re
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

NAME = "luci-app-concord-clash"
VERSION = os.environ.get("PACKAGE_VERSION", "0.3.0") + "-r1"
if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+-r1", VERSION):
    raise ValueError("expected X.Y.Z")
DEPENDS = "luci-base rpcd-mod-file curl ca-bundle ip-full kmod-nft-tproxy jsonfilter usign"
STARTER = "anytls,hysteria2,naive,vless,wireguard"
TARGETS = {
    "aarch64": ["aarch64_generic", "aarch64_cortex-a53", "aarch64_cortex-a72", "aarch64_cortex-a76"],
    "x86_64": ["x86_64"],
    "armv7": ["arm_cortex-a5_vfpv4", "arm_cortex-a7", "arm_cortex-a7_neon-vfpv4", "arm_cortex-a7_vfpv4",
              "arm_cortex-a8_vfpv3", "arm_cortex-a9", "arm_cortex-a9_neon", "arm_cortex-a9_vfpv3-d16",
              "arm_cortex-a15_neon-vfpv4"],
    "i686": ["i386_pentium4"],
}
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
    licenses = "GPL-2.0-only MIT BSD-3-Clause ISC" + (" GPL-3.0-or-later" if arch != "all" else "")
    control = temp / "control"
    control.mkdir()
    (control / "control").write_text(
        f"Package: {NAME}\nVersion: {VERSION}\nArchitecture: {arch}\n"
        f"License: {licenses}\nDepends: {', '.join(DEPENDS.split())}\nInstalled-Size: {size}\n"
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
    parser.add_argument("--starter", type=Path, help="path to popular UPX executable from the pinned release")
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
            target = next((name for name, names in TARGETS.items() if args.arch in names), None)
            if not target:
                parser.error("unsupported firmware")
            binary = src.read_bytes()
            bits, machine = {"aarch64": (2,183), "x86_64": (2,62), "armv7": (1,40), "i686": (1,3)}[target]
            if binary[:6] != b"\x7fELF" + bytes([bits,1]) or binary[18:20] != bytes([machine,0]):
                parser.error("wrong ELF architecture")
            entries = [line.split() for line in (home / "catalog").read_text().splitlines()]
            matches = [row for row in entries if row[:3] == [target, STARTER, "upx"]]
            if (len(matches) != 1 or matches[0][3:5] != [str(len(binary)), hashlib.sha256(binary).hexdigest()]
                    or not matches[0][5].endswith(f"/concord-{target}-popular-upx")):
                parser.error("incorrect starter digest or category")
            shutil.copyfile(src, home / "bin/concord")
            (home / "bin/concord").chmod(0o755)
            (home / "build").write_text("popular upx\n")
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
