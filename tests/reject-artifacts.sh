#!/bin/bash
# Test fixture. SSH is an executable connecting to a disposable OpenWrt ARM64 VM.
# Start a CACHE_ONLY=1 server on the same WORK and point PAIR at its pairing file.
set -eu
: "${WORK:?}" "${SSH:?}" "${PAIR:?}"
tmp=$WORK/v1-75f4014f32e1/aarch64/ssh/raw
mkdir -p "$(dirname "$tmp")"
mkdir "$tmp"   # refuse to touch a cached real build
trap 'rm -f "$tmp"/{concord,manifest,manifest.sig}; rmdir "$tmp"' EXIT
printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000\076\000' > "$tmp/concord"
before=$("$SSH" 'sha256sum /opt/concord-clash/bin/concord')
for mode in arch digest signature; do
    sha=$(shasum -a 256 "$tmp/concord" | cut -d' ' -f1)
    if [ "$mode" = digest ]; then sha=$(printf "%064d" 0); fi
    echo "v1-75f4014f32e1/aarch64/ssh/raw 20 $sha" > "$tmp/manifest"
    usign -S -s "$WORK/secret" -m "$tmp/manifest"
    if [ "$mode" = signature ]; then echo stale >>"$tmp/manifest"; fi
    "$SSH" 'cat >/opt/concord-clash/builder.tmp' < "$PAIR"
    if msg=$("$SSH" '/usr/libexec/concord-clash install ssh raw' 2>&1); then exit 1; fi
    case "$mode:$msg" in
        arch:*ELF*|digest:*SHA-256*|signature:*подпись*) echo "OK $mode" ;;
        *) echo "$msg"; exit 1 ;;
    esac
    test "$before" = "$("$SSH" 'sha256sum /opt/concord-clash/bin/concord')"
done
