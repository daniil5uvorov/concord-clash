#!/bin/sh
# Use only on a fresh test VM with the ready package installed.
set -eu
cd /opt/concord-clash
cc=/usr/libexec/concord-clash
test -x bin/concord
printf 'rules:\n  - MATCH,DIRECT\n' >profile.tmp
"$cc" apply local
sleep 3
"$cc" status | grep '"running":true'
ip=$(sed -n 's/^external-controller: //p' /tmp/concord-clash/config.yaml)
secret=$(sed -n 's/^secret: //p' /tmp/concord-clash/config.yaml)
test "${#secret}" -ge 32
curl -fsS "http://$ip/ui/" | grep -q MetaCubeXD
test "$(curl -so /dev/null -w '%{http_code}' "http://$ip/version")" = 401
curl -fsS -H "Authorization: Bearer $secret" "http://$ip/version"
before=$(sha256sum /tmp/concord-clash/config.yaml)
echo 'rules: [' >profile.tmp
if "$cc" apply local; then exit 1; fi
test "$before" = "$(sha256sum /tmp/concord-clash/config.yaml)"
"$cc" stop
