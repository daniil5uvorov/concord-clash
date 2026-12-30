#!/bin/sh
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$(dirname "$0")/.."
# Isolate installer paths and emulate an offline router using local fixtures.
mkdir -p "$tmp/bin" "$tmp/etc/apk/keys" "$tmp/etc/apk/repositories.d" "$tmp/etc/opkg/keys"
touch "$tmp/helper"
chmod +x "$tmp/helper"
sed -e "s|/usr/libexec/concord-clash|$tmp/helper|g" -e "s|/etc/|$tmp/etc/|g" -e "s|/bin/busybox|$tmp/busybox|g" -e 's/$(id -u)/0/g' install.sh >"$tmp/install"
export PATH="$tmp/bin:$PATH"
printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\267\000' >"$tmp/busybox"
for manager in opkg apk; do
    printf '#!/bin/sh\necho "%s $*" >> "%s/log"\n' "$manager" "$tmp" >"$tmp/bin/$manager"
    chmod +x "$tmp/bin/$manager"
done
printf 'DISTRIB_RELEASE=25.12.7\nDISTRIB_ARCH=mips_24kc\n' >"$tmp/etc/openwrt_release"
if sh "$tmp/install" >/dev/null 2>&1; then exit 1; fi
test ! -e "$tmp/log"
for version in 25.12.7 24.10.8; do
    printf 'DISTRIB_RELEASE=%s\nDISTRIB_ARCH=aarch64_generic\n' "$version" >"$tmp/etc/openwrt_release"
    sh "$tmp/install" >/dev/null
    sh "$tmp/install" >/dev/null
done
grep -qx 'apk add luci-app-concord-clash' "$tmp/log"
grep -qx 'opkg install luci-app-concord-clash' "$tmp/log"
test "$(wc -l < "$tmp/etc/opkg/concord-clash.conf")" -eq 1
test "$(wc -l < "$tmp/etc/apk/repositories.d/concord-clash.list")" -eq 1
echo different >"$tmp/etc/opkg/keys/b3d5cbd109383d7e"
if sh "$tmp/install" >/dev/null 2>&1; then exit 1; fi
grep -qx 'different' "$tmp/etc/opkg/keys/b3d5cbd109383d7e"
