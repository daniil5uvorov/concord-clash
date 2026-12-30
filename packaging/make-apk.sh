#!/bin/sh
set -eu
# apk-tools 3 with the mkpkg applet, such as Alpine's apk.static
arch=$1
version=${PACKAGE_VERSION:-0.1.0}-r1
name=luci-app-concord-clash
mkdir -p dist
set -- --info "name:$name" --info "version:$version" --info "arch:$arch" \
    --info "description:LuCI wizard for Concord and MetaCubeXD" \
    --info "license:GPL-2.0-only AND MIT" \
    --info "depends:luci-base rpcd-mod-file curl ca-bundle usign ip-full kmod-nft-tproxy jsonfilter" \
    --script post-install:packaging/postinst --script post-upgrade:packaging/postinst \
    --script pre-deinstall:packaging/prerm --files luci-app-concord-clash/rootfs \
    --output "dist/$name-$version.$arch.apk"
"${APK:-apk}" mkpkg "$@"
