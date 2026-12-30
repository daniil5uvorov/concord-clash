#!/bin/sh
# Run in a disposable VM with a Popular build.
set -eu
file=$(mktemp)
trap 'rm -f "$file"' EXIT
test_profile() {
    cat > "$file" <<YAML
proxies:
  - name: node
    type: $1
    server: 192.0.2.1
    port: 443
    uuid: 00000000-0000-4000-8000-000000000001
rules:
  - MATCH,node
YAML
    /opt/concord-clash/bin/concord -t -c "$file"
}
test_profile vless | grep '"warnings":\[\]'
test_profile ssh | grep 'excluded by Concord Clash'
# Public test keys, for syntax checks only.
cat >"$file" <<'YAML'
proxies:
  - name: test-wg
    type: wireguard
    server: 192.0.2.1
    port: 51820
    private-key: AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=
    public-key: hSDwCYkwp1R0i33ctD73Wg2/Og0mOBr066SpjqqbTmo=
    ip: 10.1.0.2
    amnezia-wg-option: {jc: 3, jmin: 40, jmax: 70}
rules:
  - MATCH,test-wg
YAML
/opt/concord-clash/bin/concord -t -c "$file" | grep '"warnings":\[\]'
