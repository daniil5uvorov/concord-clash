#!/bin/sh
# Install the signed third-party Concord Clash feed and universal LuCI package.
# The public signing key is trusted system-wide. See docs/feed.md for removal.
set -eu

fail() { echo "$*" >&2; exit 1; }

# Match the firmware's userspace ABI, not just the kernel reported by uname.
elf_arch() {
    local head machine
    head=$(hexdump -n 6 -e '6/1 "%02x"' "$1") || return 1
    machine=$(hexdump -s 18 -n 2 -e '2/1 "%02x"' "$1") || return 1
    case "$head:$machine" in
        7f454c460201:b700) echo aarch64 ;;
        7f454c460201:3e00) echo x86_64 ;;
        7f454c460101:2800) echo armv7 ;;
        7f454c460101:0300) echo i686 ;;
        *) echo unsupported ;;
    esac
}
target_arch() {
    case "$1:$(elf_arch "$2")" in
        aarch64*:aarch64) echo aarch64 ;;
        x86_64:x86_64) echo x86_64 ;;
        i386_pentium4:i686) echo i686 ;;
        arm_cortex-a[5789]_vfpv[34]*:armv7|arm_cortex-a[79]_neon*:armv7|arm_cortex-a15_neon-vfpv4:armv7) echo armv7 ;;
        arm_cortex-a[79]:armv7)
            if grep -Eq '(^|[[:space:]])(vfpv[34][^[:space:]]*|neon)([[:space:]]|$)' /proc/cpuinfo; then
                echo armv7
            else
                echo unsupported
            fi ;;
        *) echo unsupported ;;
    esac
}

# Leave existing files untouched, including files installed by concord-clash-feed.
check_file() {
    if [ -e "$2" ] || [ -L "$2" ]; then
        [ ! -L "$2" ] && [ -f "$2" ] && [ "$(sha256sum <"$1")" = "$(sha256sum <"$2")" ] ||
            fail "Conflicting file $2. Check your existing feed before continuing."
    fi
}

put_file() {
    if [ ! -e "$2" ]; then
        cp "$1" "$2"
        chmod 644 "$2"
    fi
}

install_concord() {
    [ "$(id -u)" = 0 ] || fail 'Run as root on the OpenWrt router.'
    [ -r /etc/openwrt_release ] || fail 'This installer requires OpenWrt.'
    . /etc/openwrt_release
    arch=$(target_arch "$DISTRIB_ARCH" /bin/busybox)
    [ "$arch" != unsupported ] || fail "No compatible Concord core for $DISTRIB_ARCH."
    base=https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    echo "OpenWrt $DISTRIB_RELEASE ($DISTRIB_ARCH). Adding the signed Concord Clash feed."
    case "$DISTRIB_RELEASE" in
        24.10|24.10.*)
            command -v opkg >/dev/null || fail 'Missing opkg.'
            cat >"$tmp/key" <<'KEY'
untrusted comment: Concord Clash OpenWrt feed
RWSz1cvRCTg9fjiHi2w7C6dsE50/SH9wpJJSzRVpwUKLA/NwcrmIjhng
KEY
            echo "src/gz concord_clash $base/opkg" >"$tmp/feed"
            key=/etc/opkg/keys/b3d5cbd109383d7e
            list=/etc/opkg/concord-clash.conf
            digest=0acb94a62e1153456446382e3cf3e12a069bd10811a851f7f812ca7423269217
            ;;
        25.12|25.12.*)
            command -v apk >/dev/null || fail 'Missing apk.'
            cat >"$tmp/key" <<'KEY'
-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEErW3tIvoNOVgnKuA+5YCJEwiuotZ
1xxsn2yzRmqrUwpNzNCBZ/VWCnIGqUkteHZciEU0dQsjZWoDHVpBHQq4+g==
-----END PUBLIC KEY-----
KEY
            echo "$base/apk/packages.adb" >"$tmp/feed"
            key=/etc/apk/keys/concord-clash.pem
            list=/etc/apk/repositories.d/concord-clash.list
            digest=70a80c12fcb2222682c99003f467ee82713408d53f4854a6724bf490fedc7117
            ;;
        *) fail "OpenWrt $DISTRIB_RELEASE is not supported. Use 24.10 or 25.12." ;;
    esac
    echo "$digest  $tmp/key" | sha256sum -c -
    check_file "$tmp/key" "$key"
    check_file "$tmp/feed" "$list"
    put_file "$tmp/key" "$key"
    put_file "$tmp/feed" "$list"
    case "$DISTRIB_RELEASE" in
        24.*)
            if ! opkg update; then
                # A failure in an unrelated feed must not mask a valid update.
                index=/var/opkg-lists/concord_clash
                gzip -dc "$index" | usign -V -p "$key" -m - -x "$index.sig" ||
                    fail 'Could not verify the Concord Clash index. Check network access and try again.'
                echo 'Some package lists failed to refresh. Using the verified Concord Clash index.' >&2
            fi
            opkg install luci-app-concord-clash
            ;;
        25.*)
            if ! apk update; then
                apk search -x luci-app-concord-clash | grep -q '^luci-app-concord-clash-' ||
                    fail 'Concord Clash is missing from the package index. Check network access and try again.'
                echo 'Some package lists failed to refresh. Using available signed indexes.' >&2
            fi
            apk add luci-app-concord-clash
            ;;
    esac
    test -x /usr/libexec/concord-clash || fail 'Package installation did not complete.'
    echo 'Open LuCI → Services → Concord Clash to choose a core and set up your profile.'
}

# Invoke only after the complete function has arrived.
install_concord
