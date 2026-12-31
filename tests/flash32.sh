#!/bin/sh
# QEMU uses direct boot. The same kernel also occupies the first disk partition.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p .work/mini
cd .work/mini
prefix=openwrt-24.10.8-x86-64-generic
fetch() {
    if [ ! -f "$1" ]; then
        curl -fLSs --retry 3 "https://downloads.openwrt.org/releases/24.10.8/targets/x86/64/$1" -o "$1.part"
        mv "$1.part" "$1"
    fi
    printf '%s  %s\n' "$2" "$1" | shasum -a 256 -c -
}
fetch "$prefix-kernel.bin" 75e5ec1a12c6e253173cf51a2ae5ab13380931849ab4588407e72c51cac562f3
if [ ! -f flash.img ]; then
    fetch "$prefix-squashfs-rootfs.img.gz" 4a6a274c8ea0a351e87bafc11c250820c2120fa70235fdd66db64303395686bb
    [ -s key ] || ssh-keygen -q -t ed25519 -N '' -f key
    mkdir -p build
    cp key.pub build/authorized_keys
    python3 - "$prefix" <<'PY'
import gzip, struct, sys
from pathlib import Path
kernel = Path(sys.argv[1] + '-kernel.bin').read_bytes()
root = gzip.open(sys.argv[1] + '-squashfs-rootfs.img.gz').read()
align = lambda n: (n+65535) & ~65535
size = 32 * 1024**2
start = 65536
offset = start + align(len(kernel))
overlay = offset + align(struct.unpack_from('<Q', root, 40)[0])
assert root[:4] == b'hsqs' and overlay < size
with open('flash.new', 'wb') as disk:
    disk.truncate(size)
    disk.seek(446)
    for begin, end in [(start, offset), (offset, size)]:
        disk.write(struct.pack('<B3sB3sII', 0, bytes(3), 0x83, bytes(3), begin//512, (end-begin)//512))
    disk.seek(510)
    disk.write(bytes.fromhex('55aa'))
    disk.seek(start)
    disk.write(kernel)
    disk.seek(offset)
    disk.write(root[:overlay-offset])
with open('build/overlay.img','wb') as fs:
    fs.truncate(size-overlay)
Path('build/offset').write_text(str(overlay//65536))
PY
    docker run --rm -v "$PWD/build:/lab" debian:bookworm-slim sh -ec '
        mkdir -p /tmp/data/upper/etc/dropbear /tmp/data/upper/etc/uci-defaults /tmp/data/work
        ln -s 2 /tmp/data/.fs_state
        install -m 600 /lab/authorized_keys /tmp/data/upper/etc/dropbear/authorized_keys
        cat >/tmp/data/upper/etc/uci-defaults/99-lab-network <<NET
uci set network.lan.ipaddr=10.0.2.15
uci set network.lan.netmask=255.255.255.0
uci set network.lan.gateway=10.0.2.2
uci set network.lan.dns=10.0.2.3
uci set dhcp.lan.ignore=1
uci commit network
uci commit dhcp
NET
        mkfs.ext4 -q -F -I 256 -N 2048 -b 4096 -O ^has_journal -m 0 -d /tmp/data /lab/overlay.img
        e2fsck -fn /lab/overlay.img
    '
    dd if=build/overlay.img of=flash.new bs=65536 seek="$(cat build/offset)" conv=notrunc
    test "$(wc -c <flash.new)" -eq 33554432
    mv flash.new flash.img
    rm -f build/overlay.img
fi
echo 'Local 32 MiB guest. LuCI http://127.0.0.1:18112/ and SSH on port 22262.'
exec qemu-system-x86_64 -accel tcg -cpu max -m 128 -smp 2 -nographic \
    -kernel "$prefix-kernel.bin" -append 'console=ttyS0,115200 root=/dev/vda2 ro rootwait' \
    -drive if=virtio,format=raw,file=flash.img \
    -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:22262-:22,hostfwd=tcp:127.0.0.1:18112-:80
