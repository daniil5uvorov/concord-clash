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
elf32() { elf "$1"; printf '\001' | dd of="$tmp" bs=1 seek=4 conv=notrunc 2>/dev/null; }
elf32 '\050\000'
[ "$(elf_arch "$tmp")" = armv7 ]
for fw in arm_cortex-a5_vfpv4 arm_cortex-a7_neon-vfpv4 arm_cortex-a8_vfpv3 arm_cortex-a9_vfpv3-d16 arm_cortex-a15_neon-vfpv4; do
    [ "$(target_arch "$fw" "$tmp")" = armv7 ]
done
[ "$(target_arch aarch64_cortex-a53 "$tmp")" = unsupported ]
[ "$(target_arch arm_arm926ej-s "$tmp")" = unsupported ]
elf32 '\003\000'
[ "$(target_arch i386_pentium4 "$tmp")" = i686 ]
[ "$(target_arch i386_pentium-mmx "$tmp")" = unsupported ]
elf '\267\000'
for fw in aarch64_generic aarch64_cortex-a53 aarch64_cortex-a72 aarch64_cortex-a76; do
    [ "$(target_arch "$fw" "$tmp")" = aarch64 ]
done
