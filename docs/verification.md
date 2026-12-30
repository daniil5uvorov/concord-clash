# Verification for LuCI v0.1.2

The wizard used the same v0.1.1 core catalog in both tests. A mobile browser viewport (390 px) selected uncompressed Popular on an ARM64 OpenWrt 25.12.7 VM with 469 MiB free. On an x86-64 OpenWrt 24.10.8 VM limited to 24.8 MiB free, it selected UPX. Both downloads completed and matched the catalog hashes. Switching to UPX manually on the running ARM64 VM restarted the service with the same profile.

The tests cover exact space thresholds, the 1 MiB reserve, insufficient space, manual overrides, returning to automatic mode and architectures with only one available format. The installer rejected invalid requests without replacing the current binary.

## Core verification for v0.1.1

The test machines used official OpenWrt images with verified SHA-256 checksums. The release cores were cross-compiled on Apple Silicon using Rust 1.100.0, cargo-zigbuild 0.23.0, Zig 0.17.0 and UPX 5.3.1. The source revision was [Concord 75f4014](https://github.com/concord-net/concord/tree/75f4014f32e149732979cf167485820199263400).

## Core tests

All 18 published executables passed a local VLESS + REALITY + XHTTP test in QEMU. The [test](https://github.com/daniil5uvorov/concord-openwrt/blob/v0.1.1/tests/xhttp.py) runs two copies of the actual executable and a local TLS fixture, validates the configuration, transfers a unique value through the proxy using stream-one and stops the server to check that there is no direct fallback. A slow x86-64 VM initially missed the startup deadline. The check now waits for both endpoints and the same executable passed on retry.

| VM | CPU | Builds tested | Popular UPX, bytes | Extended UPX, bytes | Full UPX, bytes |
| --- | --- | ---: | ---: | ---: | ---: |
| 25.12.7 armsr/armv8 | aarch64_generic | 6 | 13,146,504 | 13,484,304 | 14,092,416 |
| 24.10.8 x86/64 | x86_64 | 6 | 14,826,384 | 15,222,256 | 15,914,044 |
| 25.12.7 armsr/armv7 | arm_cortex-a15_neon-vfpv4 | 3 | 13,110,660 | 13,466,260 | 14,064,332 |
| 24.10.8 x86/generic | i386_pentium4 | 3 | 15,152,692 | 15,568,888 | 16,284,364 |

## Scope

The installer rejected an incorrect SHA-256 digest and an x86-64 ELF presented to the ARM64 VM. The Popular core accepted a WireGuard profile with AmneziaWG options and quarantined an SSH node. Parsing the options does not establish interoperability with a live AmneziaWG server.

Earlier integration checks used an ARM64 VM with a DIRECT profile. TCP and UDP from a separate network namespace reached their test destinations through the LAN rules. The nftables table and policy routing rule were removed after stopping the service. A local subscription fixture populated the Proxy group. The browser test reached the MetaCubeXD overview from LuCI.

No physical routers or customer subscriptions were used. The tests do not cover every individual protocol, every CPU model or every package and firmware combination. These files were built locally while GitHub-hosted jobs were queued.
