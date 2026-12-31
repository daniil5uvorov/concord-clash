#!/bin/sh
set -eu
# apk-tools 3 with the mkpkg applet, such as Alpine's apk.static
arch=$1
version=${PACKAGE_VERSION:-0.3.0}-r1
name=luci-app-concord-clash
mkdir -p dist
licenses='GPL-2.0-only AND MIT AND BSD-3-Clause AND ISC'
[ "$arch" = noarch ] || licenses="$licenses AND GPL-3.0-or-later"
set -- --info "name:$name" --info "version:$version" --info "arch:$arch" \
    --info "description:LuCI wizard for Concord and MetaCubeXD" \
    --info "license:$licenses" \
    --info "depends:luci-base rpcd-mod-file curl ca-bundle ip-full kmod-nft-tproxy jsonfilter usign" \
    --script post-install:packaging/postinst --script post-upgrade:packaging/postinst \
    --script pre-deinstall:packaging/prerm --files luci-app-concord-clash/rootfs \
    --output "dist/$name-$version.$arch.apk"
"${APK:-apk}" mkpkg "$@"
