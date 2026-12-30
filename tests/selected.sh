#!/bin/sh
# Run in a disposable VM with a VLESS-only or popular build.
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
