#!/bin/sh
# Disposable OpenWrt VM only. Requires kmod-tun, kmod-veth and an isolated ccclient
# netns with a default route and resolv.conf pointing to the VM's LAN.
set -eu
cd /opt/concord-clash
cc=/usr/libexec/concord-clash
test -e /var/run/netns/ccclient
lan=$(ubus call network.interface.lan status | jsonfilter -e '@["ipv4-address"][0].address')
client() { ip netns exec ccclient "$@"; }
before=$(uci export dhcp | sha256sum)
main=$(ip route show default)
for transport in tun mixed lan; do
    echo "Testing $transport"
    cat > profile.tmp <<EOF
# cc-dns: fake
mode: rule
log-level: info
ipv6: false
dns:
  enable: true
  ipv6: false
  listen: $lan:7874
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  fake-ip-filter-mode: blacklist
  fake-ip-filter: ['+.lan', '+.local', '+.example.org']
  nameserver: ['127.0.0.1:53']
  proxy-server-nameserver: ['127.0.0.1:53']
rules:
  - DOMAIN,api4.ipify.org,DIRECT
  - MATCH,REJECT
EOF
    if [ "$transport" != lan ]; then
        cat >>profile.tmp <<EOF
tun:
  enable: true
  device: cc-tun
  auto-route: false
  auto-redirect: false
  auto-detect-interface: false
  mtu: 1500
EOF
    fi
    "$cc" apply "$transport"
    test "$main" = "$(ip route show default)"
    if [ "$transport" != lan ]; then
        ip -4 route show table 52202 | grep 'default dev cc-tun'
    fi
    client nslookup api4.ipify.org "$lan" | grep '198\.18\.'
    real=$(client nslookup example.org "$lan")
    echo "$real" | grep -q '^Address: [0-9]'
    if echo "$real" | grep -q '198\.18\.'; then exit 1; fi
    client curl -4fsS -m 12 https://api4.ipify.org -o /dev/null
    sleep 1
    "$cc" logs | grep -i 'api4.ipify.org.*DIRECT' | tail -1
    "$cc" logs | grep -qi 'api4.ipify.org.*DIRECT'
    "$cc" stop
    sleep 1
    test "$before" = "$(uci export dhcp | sha256sum)"
    ! nft list table ip concord_clash 2>/dev/null || exit 1
    ! ip link show cc-tun 2>/dev/null || exit 1
    ! ip -4 rule show | grep -q 'lookup 5220[12]' || exit 1
    ! nft list chain inet fw4 forward | grep -q 'cc-tun' || exit 1
done
