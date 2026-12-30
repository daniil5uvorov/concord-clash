#!/bin/sh
set -eu
. ./luci-app-concord-clash/rootfs/opt/concord-clash/bin/arch
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
elf() { printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000\002\000' >"$tmp"; printf "$1" >>"$tmp"; }
elf '\267\000'
[ "$(elf_arch "$tmp")" = aarch64 ]
[ "$(target_arch aarch64_cortex-a53 "$tmp")" = aarch64 ]
[ "$(target_arch aarch64_generic "$tmp")" = aarch64 ]
[ "$(target_arch x86_64 "$tmp")" = unsupported ]
elf '\076\000'
[ "$(elf_arch "$tmp")" = x86_64 ]
[ "$(target_arch aarch64_generic "$tmp")" = unsupported ]
[ "$(target_arch x86_64 "$tmp")" = x86_64 ]
echo hi >"$tmp"
[ "$(elf_arch "$tmp")" = unsupported ]
