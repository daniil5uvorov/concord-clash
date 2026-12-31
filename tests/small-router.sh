#!/bin/sh
# Persistent local QEMU guest. The kernel is outside the root filesystem.
set -eu
cd "$(dirname "$0")/.."
umask 077
lab=.work/small-router
mkdir -p "$lab"
cd "$lab"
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
    fetch "$prefix-ext4-rootfs.img.gz" cf39cd1043fbff86ad2936c951fd6afe607437acf3531082cf11b20febc95b03
    [ -s key ] || ssh-keygen -q -t ed25519 -N '' -f key
    # Keep the private key outside the container.
    mkdir -p build
    cp key.pub build/authorized_keys
    gzip -dc "$prefix-ext4-rootfs.img.gz" >build/root.img
    cat >build/network <<'EOF'
uci set network.lan.ipaddr=10.0.2.15
uci set network.lan.netmask=255.255.255.0
uci set network.lan.gateway=10.0.2.2
uci set network.lan.dns=10.0.2.3
uci set dhcp.lan.ignore=1
uci commit network
uci commit dhcp
EOF
    docker run --rm -v "$PWD/build:/lab" debian:bookworm-slim sh -ec '
        mkdir /tmp/root
        debugfs -R "rdump / /tmp/root" /lab/root.img
        cd /tmp/root
        test -f etc/openwrt_release && test -f www/cgi-bin/luci
        mkdir -p etc/dropbear
        install -m 600 /lab/authorized_keys etc/dropbear/authorized_keys
        install -m 755 /lab/network etc/uci-defaults/99-lab-network
        truncate -s 48M /lab/new.img
        mkfs.ext4 -q -F -I 256 -N 4096 -b 4096 -O ^has_journal -m 0 -d /tmp/root /lab/new.img
        e2fsck -fn /lab/new.img
    '
    mv build/new.img flash.img
    rm -f build/root.img
fi
echo 'Local test guest only. LuCI at http://127.0.0.1:18110/ and SSH on port 22260.'
exec qemu-system-x86_64 -accel tcg -cpu max -m 128 -smp 2 -nographic \
    -kernel "$prefix-kernel.bin" -append 'console=ttyS0,115200 root=/dev/vda rw rootwait' \
    -drive if=virtio,format=raw,file=flash.img \
    -nic user,model=virtio-net-pci,hostfwd=tcp:127.0.0.1:22260-:22,hostfwd=tcp:127.0.0.1:18110-:80
