#!/bin/sh
# Start on the computer's LAN address. Only for a trusted network.
set -eu
cd "$(dirname "$0")"
case "$(uname)" in
    Darwin) ip=$(ipconfig getifaddr "$(route -n get default | awk '/interface:/{print $2}')") ;;
    Linux) ip=$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if ($i=="src") print $(i+1)}') ;;
    *) ip='' ;;
esac
export LISTEN_IP=${LISTEN_IP:-$ip}
case "$LISTEN_IP" in
    192.168.*|10.*|172.1[6-9].*|172.2?.*|172.3[01].*) ;;
    *) echo 'Укажите локальный IPv4 компьютера через LISTEN_IP' >&2; exit 1 ;;
esac
export PUBLIC_URL=http://$LISTEN_IP:8787
docker compose up --build
