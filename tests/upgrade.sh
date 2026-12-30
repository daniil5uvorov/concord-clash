#!/bin/sh
# A running 0.1.4 only had rules.active. The new stop script must remove
# its TPROXY route as well, without touching unrelated TUN-only rules.
set -eu
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
sed "s|cd /tmp/concord-clash|cd '$d'|" luci-app-concord-clash/rootfs/opt/concord-clash/bin/clash-rules >"$d/test"
for tool in nft ip; do
    printf '#!/bin/sh\necho "$@" >>calls\n' >"$d/$tool"
    chmod +x "$d/$tool"
done
export PATH="$d:$PATH"
touch "$d/rules.active"
sh "$d/test" stop
grep -qx -- '-4 rule del pref 10521 fwmark 0xcc01 lookup 52201' "$d/calls"
grep -qx -- '-4 route del local default dev lo table 52201' "$d/calls"
test ! -e "$d/rules.active"
: >"$d/calls"
touch "$d/rules.active" "$d/use.tun"
sh "$d/test" stop
! grep -q 52201 "$d/calls" || exit 1
grep -q 52202 "$d/calls"
: >"$d/calls"
sh "$d/test" stop
test ! -s "$d/calls"
