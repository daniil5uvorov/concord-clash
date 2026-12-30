#!/bin/bash
# Double-click from Finder. Prefer the prepared native macOS toolchain.
set -eu
cd "$(dirname "$0")"
export PATH="$PWD/.work/tools/bin:$PWD/.work/usignbuild:$PWD/.work/upxbuild:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! [ -x .work/upxbuild/upx ] || ! [ -x .work/usignbuild/usign ]; then
    exec ./start-builder.sh
fi
umask 077
export WORK="$PWD/.work" RUSTUP_TOOLCHAIN=1.100.0
export ZIG_GLOBAL_CACHE_DIR="$WORK/zig-cache"
export CARGO_BUILD_JOBS=${JOBS:-6}
if [ -d /opt/homebrew/opt/llvm@22 ]; then
    export PATH="/opt/homebrew/opt/llvm@22/bin:$PATH"
    export LIBCLANG_PATH=/opt/homebrew/opt/llvm@22/lib
fi
for tool in cargo cargo-zigbuild zig cmake usign upx python3; do
    command -v "$tool" >/dev/null || { echo "Не найден $tool"; exit 1; }
done
ip=${LISTEN_IP:-}
if [ -z "$ip" ]; then
    for interface in $(route -n get default 2>/dev/null | awk '/interface:/{print $2}') en0 en1; do
        ip=$(ipconfig getifaddr "$interface" 2>/dev/null || true)
        case "$ip" in 192.168.*|10.*|172.1[6-9].*|172.2?.*|172.3[01].*) break ;; *) ip='' ;; esac
    done
fi
case "$ip" in
    127.0.0.1|192.168.*|10.*|172.1[6-9].*|172.2?.*|172.3[01].*) ;;
    *) echo "Укажите адрес Mac в LAN через LISTEN_IP"; exit 1 ;;
esac
export BIND="$ip" PORT=${PORT:-28787}
export PUBLIC_URL="http://$ip:$PORT"
echo 'Скопируйте строку после LuCI в поле «Код подключения к сборщику».'
echo 'Используйте только в доверенной локальной сети. Остановка через Ctrl+C.'
exec python3 -m builder.server
