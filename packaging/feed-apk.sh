#!/bin/sh
# Run in a disposable Linux environment with apk-tools 3 (full build).
set -eu
stage=$(cd "$1" && pwd)
key=$(readlink -f "$2")
apk=${APK:-apk}
cd "$stage"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/root/etc/apk/keys" "$tmp/root/etc/apk/repositories.d" "$tmp/trust"
cp apk.pem "$tmp/trust/concord-clash.pem"
cp apk.pem "$tmp/root/etc/apk/keys/concord-clash.pem"
cp concord-clash.list "$tmp/root/etc/apk/repositories.d/concord-clash.list"
"$apk" mkpkg --info name:concord-clash-feed --info version:1.0.0-r1 --info arch:noarch \
    --info 'description:Trust the third-party Concord Clash signing key and enable its package feed' \
    --info license:GPL-2.0-only --files "$tmp/root" --output concord-clash-feed.apk --sign "$key"
"$apk" --keys-dir "$tmp/trust" verify concord-clash-feed.apk
cd apk
"$apk" adbsign --allow-untrusted --sign "$key" ./*.apk
"$apk" --keys-dir "$tmp/trust" verify ./*.apk
"$apk" mkndx --keys-dir "$tmp/trust" --sign "$key" --output packages.adb ./*.apk
