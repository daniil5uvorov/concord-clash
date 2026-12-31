# Verification

## LuCI v0.4.4

- The ARMv8 lab ran OpenWrt 25.12.2 with Full v0.1.3. We confirmed inline providers were absent from `/providers/proxies` and present in `/proxies` with their provider names. The English LuCI view created and tested a two-hop inline bridge. The Russian view reopened it and offered a third hop. Both layouts passed at 320, 390 and 1440 pixels.
- A generated three-hop profile used two inline providers and a shared YAML payload. A request through the router’s local proxy returned HTTP 200 from example.org. Three loopback SOCKS servers recorded the expected connections in order. This isolates bridge routing from commercial subscription services.
- The browser tests simulated successful update replies, then interrupted module loading. On ARMv8 one failed read recovered automatically. On the 32 MiB x86-64 setup guest four interrupted reads produced **Reopen**. Both cases issued one installation request and kept the same LuCI document. The unit test also covers a temporary RPC failure.

### Published v0.4.4 upgrades

The [release](https://github.com/daniil5uvorov/concord-clash/releases/tag/v0.4.4) contains 16 APKs and 16 IPKs. We compared asset digests to the manifest and verified the [feed signature and catalog](https://github.com/daniil5uvorov/concord-clash/tree/b33c11f96999faca14ca7ff9b9ed7ae532b114e0). Each guest installed the public universal package from LuCI over 0.4.3-r1. For the two new-view tests, we loaded the candidate UI into the browser and restored the previous package files on disk before clicking **Update app**.

| Guest | Browser at the time of the click | Document navigations | Free overlay after upgrade |
| --- | --- | --- | --- |
| 24.10.8 x86-64, Popular UPX, setup | New view | 0 | 1,940 KiB |
| 24.10.8 x86-64, Popular UPX, running | Original 0.4.3 | 1 | 2,188 KiB |
| 25.12.2 ARMv8, Full raw, running | New view | 0 | RAM filesystem |

The two x86 guests used 32 MiB disks and 128 MiB RAM. Both configured guests retained the same profile, mode, dashboard secret, build selection and core hashes. Both returned HTTP 200 through the local proxy. The ARMv8 profile used an inline bridge as the default route. Both hops recorded the request after installation. No guest logged a kernel OOM kill.

On a separate fresh ARM browser visit the LuCI shell failed to initialize once before the view could load. The retry and six subsequent reloads passed. The in-place update avoids reloading that shell. It cannot repair an independent failure to load LuCI itself.

## LuCI v0.4.3 code review

The review covered the application code in this repository. It included the LuCI views, YAML and list handling, proxy providers and bridges, rpcd permissions, service and firewall scripts, core installation and recovery, SSH setup, the VPS installer, package creation, signed feeds and GitHub workflows. It did not cover the upstream Concord source, its separate build repository, OpenWrt internals or the internals of Ace, the YAML library and MetaCubeXD. This is a maintainer review, with no independent security certification.

- Bridge selection compares IPs with IPs and names with names across local and subscription nodes. Tests cover ports, DNS case and trailing dots, IPv6 spellings, distinct aliases, numeric labels and repeated hops.
- Changing the log level or a list target used to move managed lists and QUIC blocking above manual exceptions. Regression tests check that existing rule positions survive both edits.
- The SSH helper now checks the monotonic session deadline during deployment and result retrieval even if cleanup is delayed. Tests cover malformed and expired deadlines and credentials from another tab.
- The updater now restores its own core backup on a handled interruption and leaves pre-existing recovery files alone. This cannot guarantee recovery after power loss or an uncatchable process kill.
- A clean build of the dashboard matched the contents of all 138 bundled files. Extraction now rejects broken archives and removes incomplete output.

We ran the Python suite on macOS and Linux, the JavaScript model tests, architecture, installer and upgrade scripts, and workflow checks. We reviewed ShellCheck and Ruff diagnostics. BusyBox shell extensions and cross-file variables need manual interpretation. The SSH script supplies the Python installer’s `request` variable in a validated header. On an OpenWrt 24.10.8 guest we simulated a package manager exit after removing the core, an expired setup session and a damaged UI archive in a temporary directory. We checked recovery and cleanup without changing the installed service.

### Published package checks

We matched the [v0.4.3 release](https://github.com/daniil5uvorov/concord-clash/releases/tag/v0.4.3) asset digests to the SHA-256 manifest, including 16 IPKs and 16 APKs. We downloaded and checked the universal IPK, source archive and notice, then verified the [signed update manifest](https://github.com/daniil5uvorov/concord-clash/tree/1ce27d06fe9587ede636cc27a770ca18260d33e1) with the bundled public key. The catalog matched the source tree.

All three QEMU guests updated from 0.4.2-r1 to 0.4.3-r1 using **Update app** in LuCI. The table shows space after the update. The two x86 guests used 32 MiB disks and 128 MiB RAM. The ARM guest used a RAM filesystem and 384 MiB RAM.

| OpenWrt | Package manager | Popular v0.1.3 | State | Free overlay |
| --- | --- | --- | --- | --- |
| 24.10.8 x86-64 | opkg | UPX | Setup wizard | 1,944 KiB |
| 24.10.8 x86-64 | opkg | UPX | Running | 2,192 KiB |
| 25.12.2 ARMv8 | apk | Raw | Running | RAM filesystem |

- Both running guests retained the same profile, mode, build, dashboard secret and core hashes. HTTPS requests through the local proxy returned 200 using a DIRECT rule. This checks local service health. It does not measure a remote bridge connection.
- All three reported the current version and no further updates. No kernel OOM kill was logged. On the setup guest the automatic browser reload failed once during LuCI initialization. Reopening the page worked. Four subsequent reloads with the update notification passed. If the page stays blank after upgrading, reload LuCI and check the installed version.
- On x86-64 the wizard setup screen and all eight tabs of the configured application passed layout checks at 320, 390, 600, 768 and 1280 pixels in English and Russian.
- On ARMv8 the same address test failed on 0.4.2 and passed on 0.4.3. A local node and a file provider shared an IP with different ports. Neither duplicate appeared as a valid exit for that IP. The sslip.io alias stayed selectable. The picker also excluded an equivalent domain with different capitalization and a trailing dot. We checked both languages at 320, 390 and 1440 pixels. The controller did not list a separate inline provider in this test.

## LuCI v0.4.2

We compared the [release](https://github.com/daniil5uvorov/concord-clash/releases/tag/v0.4.2) with the SHA-256 manifest, including 16 IPKs and 16 APKs. We checked the [feed signature and catalog](https://github.com/daniil5uvorov/concord-clash/tree/06eb7419ab2bfc0cb9d1de91afa4460f07a2cfba). Both guests ran the published packages.

### 32 MiB flash lab

Run `sh tests/flash32.sh` with QEMU, Python 3, Docker, curl, shasum and OpenSSH. The script reuses `.work/mini/flash.img`. The OpenWrt 24.10.8 x86-64 guest has 128 MiB RAM and a 32 MiB virtual disk. It stores a partition table, kernel, stock SquashFS and writable ext4 overlay within that limit. QEMU boots the same kernel directly. This checks capacity and memory pressure, not physical flash wear, bad blocks or a specific router's bootloader.

Use [local LuCI](http://127.0.0.1:18112/) or `ssh -i .work/mini/key -p 22262 root@127.0.0.1`. The guest starts without a LuCI password. Keep the ports local, set a password on a shared machine and run `poweroff` inside the guest when finished.

- The signed 0.4.1 installer left 14,460 KiB free out of the original 20,044 KiB. Automatic UPX selection left 1,968 KiB with Popular and 1,068 KiB with Full before applying a profile.
- The previous updater exhausted memory on a running Full reinstall. Its first recovery write ran before the filesystem released the old blocks. The lab copy was restored manually and verified before testing the fix.
- With the patched helper, repeating the same install preserved the PID. Switching Full → Popular → Full preserved configuration hashes and HTTPS returned 200 after each change. Injecting a startup failure triggered a verified download of the old core. All five hashes matched after rollback and HTTPS returned 200.
- A subscription with VLESS and Hysteria 2 on one IP offered no bridge in English or Russian. Two test subscriptions included three nodes on one address and one on another. Only the distinct exit appeared. The SOCKS5 fixture recorded both hops during the HTTPS check.

**Published package tests**

- We restored the original 0.4.1 files, verified their hashes, then clicked **Update app** with Full UPX running and 1,048 KiB free. Version 0.4.2 left 1,036 KiB free. The profile, mode, bundle, key and core hashes matched. The test bridge traversed both subscription nodes. All eight tabs passed in English and Russian at 320, 390, 600, 768 and 1280 pixels. MetaCubeXD returned HTTP 200. No additional OOM kills occurred during the upgrade or dashboard check. After a reboot the five hashes still matched, the service started automatically, both provider caches loaded and the exact bridge passed another HTTPS check.
- A second guest used the same disk and RAM with 1,024 overlay inodes instead of 2,048, giving it 256 KiB more usable space. We installed 0.4.2 from scratch with Popular UPX. We then put the verified v0.1.1 Popular UPX binary and version record in place, started a direct test profile and clicked **Update core**. Free space grew from 192 KiB to 2,192 KiB. The v0.1.3 checksum and all profile hashes matched, HTTPS returned 200 and there were no OOM kills.
- The second update succeeded because the new binary was smaller. A growing core still requires enough space for its final size and a 1 MiB reserve. Prefer Popular on a 32 MiB device. Full left very little room for package growth or user data.

## LuCI v0.4.1

We compared the [release](https://github.com/daniil5uvorov/concord-clash/releases/tag/v0.4.1) with its SHA-256 manifest, including 16 IPKs and 16 APKs, and verified the [signed feed](https://github.com/daniil5uvorov/concord-clash/tree/a83e9f9656cf0534cf29b2d1860ddd1ab61454f0). All three guests upgraded from the published 0.4.0-r1 to 0.4.1-r1 through **Update app**. Their installed helper and JavaScript hashes matched the release sources.

- **OpenWrt 24.10.8 x86-64, opkg, Full UPX.** With 2,416 KiB free, the running guest restarted the service and retained the eight-bridge profile, bundle, key and core hashes. HTTPS through both subscription nodes returned 200. No OOM kills occurred during this boot.
- **OpenWrt 24.10.8 x86-64, opkg, Popular UPX.** The guest without a profile stayed in the setup wizard with its core installed. We then staged the verified v0.1.1 binary and clicked **Update core** with 1,340 KiB free. The signed catalog checksum matched v0.1.3, the core stayed stopped and 3,336 KiB were free afterwards.
- **OpenWrt 25.12.2 ARM64, apk, Popular uncompressed.** The PID stayed the same. Profile, key, bundle and core hashes matched. HTTPS through the local proxy returned 200.
- **Provider availability.** Removing the entry node on a reverse bridge changed the controller delay check from HTTP 200 to 503. Restoring it returned 200 through the same two hops. On a cold boot with no network yet, requests failed until Concord fetched the feeds. The wizard and all eight tabs passed layout checks in both languages.

On the running small router below, 0.4.0 underestimated memory released by stopping UPX and rejected a core upgrade before touching the installed binary. The patched updater paused Concord, rechecked available RAM, then upgraded Popular UPX from v0.1.1 to v0.1.3 through LuCI. Free space grew from 1,324 KiB to 3,320 KiB. The profile, key, bundle and expected v0.1.3 core checksums matched, the service resumed and HTTPS through the proxy returned 200. No OOM kills occurred on that guest.

## LuCI v0.4.0

We checked [all 43 published assets](https://github.com/daniil5uvorov/concord-clash/releases/tag/v0.4.0) against the release manifest and verified the [signed feed](https://github.com/daniil5uvorov/concord-clash/tree/5e73daa852cf95295195a2f5d35be4ac9aaa81bf). The feed catalog matched the package. The browser checks used English and Russian.

- **OpenWrt 25.12.2, ARM64, apk.** Update app upgraded 0.3.0-r1 to 0.4.0-r1. The Popular core stayed running with the same PID. Configuration, key, bundle and core hashes matched. HTTPS through the local proxy returned 200.
- **OpenWrt 24.10.8, x86-64, opkg.** Update app upgraded the stock 0.3.0-r1 package on a stopped Popular guest with 3,360 KiB free. On a running Full guest with 2,412 KiB free we used a development build of the new updater to install the public package. The service restarted with all eight test bridges, unchanged profile, key, bundle and core hashes. HTTPS through two subscription nodes returned 200.
- **Update core.** We installed a verified older Popular UPX binary and its version record on the stopped guest. With 1,344 KiB free, the LuCI button upgraded v0.1.1 to v0.1.3. The service stayed stopped, the downloaded checksum matched the catalog and 3,340 KiB were free afterwards.
- **Clean installation.** A separate guest installed 0.4.0-r1 and dependencies from the signed feed and selected Popular UPX automatically. Both MetaCubeXD and a request through a local proxy with a direct default rule returned HTTP 200. After reboot, hashes matched and the proxy served HTTPS again.

### Small router lab

Run `sh tests/small-router.sh` from the repository root with QEMU, Docker, curl, shasum and OpenSSH available. The script checks the hashes of the OpenWrt 24.10.8 x86-64 kernel and root filesystem. It repacks the filesystem with a smaller inode table on a 48 MiB ext4 disk. QEMU loads the kernel separately and supplies 128 MiB of RAM. This measures a constrained writable disk, not a physical 48 MiB flash layout.

The persistent guest lives under `.work/small-router/`. LuCI listens at `http://127.0.0.1:18110/` and SSH is available with `ssh -i .work/small-router/key -p 22260 root@127.0.0.1`. Set a lab password before using LuCI on a shared machine. Use `poweroff` inside the guest to stop it. Running the script again reuses the same disk.

- The public installer installed v0.3.0 and its dependencies. The wizard selected Popular UPX automatically. The guest had about 15.5 MiB free before core installation and 3.3 MiB afterwards.
- In a second guest with the same disk and RAM limits, the previous installer rejected Full UPX with 3.3 MiB free. RAM staging allowed switching to Full. A local package upgrade with 2.4 MiB free initially failed the opkg size check. Moving the bundled archive to RAM allowed opkg to complete the upgrade. The profile, core, secret and bundle digests were unchanged.
- The initial Full UPX test exhausted memory during startup with the rollback copy and dashboard both in RAM. Deferring the dashboard allowed the replacement to complete. Unit tests cover startup rollback and refusal with insufficient RAM.
- The bridge lab used local HTTP provider fixtures and SOCKS5 endpoints with Full. HTTPS requests traversed two provider nodes, a provider node and a static node in both directions, and a three-hop path through nodes from two subscriptions and a static server. The tests included duplicate names across feeds, regular expression characters and a cold cache.
- Updating the exit port redirected new requests to that port. Removing the exit produced REJECT. Restoring it brought back HTTP 200. This checks provider refresh and TCP routing. It does not establish a minimum for every router or test every protocol pair.

## LuCI v0.3.0

We checked [the release](https://github.com/daniil5uvorov/concord-clash/releases/tag/v0.3.0) against its SHA-256 manifest, including 16 IPKs and 16 APKs. We verified the [signed feed](https://github.com/daniil5uvorov/concord-clash/tree/e8f086f62c19d63eb9535171f2e5957fd41eb7b1) and upgraded from 0.2.1-r1 to 0.3.0-r1 using **Update app** on two virtual routers. Both kept the running core PID and identical profile, mode, bundle selection and dashboard secret digests.

- **OpenWrt 24.10.8 x86-64, opkg.** The domain list digest matched. The direct and bridged requests both returned HTTP 200 after the upgrade, with the expected targets in the log.
- **OpenWrt 25.12.2 ARM64, apk.** The package and index passed APK verification. The Russian update screen reported success. HTTPS via the router's local proxy returned HTTP 200.
- During publication the CDN briefly served a previous manifest with a newer signature. Both routers rejected it. The standard update worked once the cache refreshed. Keep signature checks enabled and retry in a few minutes if this happens at release time.

A disposable OpenWrt 24.10.8 x86-64 router running Popular connected to three ARM64 guests on an isolated QEMU network. The LuCI wizard provisioned two Debian 12 hosts and one Ubuntu Server 24.04 host. Moscow, Germany and Finland are labels for local guests.

- All six ordered pairs passed the exact outbound HTTPS check with VLESS. A VLESS to Hysteria 2 bridge also passed.
- A saved Moscow → Germany route dialed Finland. Packet captures showed Germany receiving a connection from Moscow and Finland receiving one from Germany.
- A domain list routed example.org through Moscow → Germany while the default rule sent example.com directly through Germany. Both requests returned HTTP 200.
- With the first hop stopped, a new bridge failed the check. The previous profile's digest matched after rollback and the direct route worked. Refreshing Germany preserved the profile and local domain list.
- Chrome exercised all eight tabs in English and Russian at 320, 390, 600, 768 and 1280 pixels. The server page also passed tests for search, removal of an unused bridge and protection of a route still in use.
- The YAML tests cover migration, all ordered pairs, longer routes, loop prevention, deletion guards and credential refresh. This lab does not measure throughput or validate every possible combination of protocols.

## LuCI v0.2.1

We verified the manifest signature and compared the 16 IPKs, 16 APKs and supporting assets in [v0.2.1](https://github.com/daniil5uvorov/concord-clash/releases/tag/v0.2.1) against their published SHA-256 digests. Both guests upgraded from v0.2.0 using the [public signed feed](https://github.com/daniil5uvorov/concord-clash/tree/36b338a46528f88eda6067505f8b2fb06a0d0cb0).

* **OpenWrt 25.12.2 ARM64, apk.** Update all kept the running Full core's PID. HTTPS through Hysteria 2 returned HTTP 200 after the update. All seven tabs passed browser checks in English and Russian at 320, 390, 600, 768 and 1280 pixels.
* **OpenWrt 24.10.8 x86-64, opkg.** Update app retained the stopped Popular UPX core. Tests with the published package verified MetaCubeXD authentication, invalid YAML rejection, client DNS, routing, logs and cleanup in TUN, mixed and TPROXY modes with Fake-IP.
* **Separate first run on 24.10.8.** The installer from install-v2 installed the signed universal package. Both wizard steps passed layout checks in both languages. With enough space available the wizard installed uncompressed Popular and offered SSH tools on demand.

The SHA-256 digests of the profile, mode, core binary, build selection and dashboard secret matched before and after each upgrade. Both update checks then reported v0.2.1-r1 and core release v0.1.3 with no pending update. These were local QEMU guests. Public hosting firewalls and physical routers were outside this test.

In a browser test on OpenWrt 25.12.2, we dropped the HTTP response after each of four operations reached the router. These were SSH key preparation, deployment, fetching the generated credentials and applying the profile. LuCI recovered the matching job and repeated only the read. The browser issued one deployment. The connection test reached example.org through Hysteria 2. The VPS kept one port redirect and removed the temporary SSH authorization. The router cleared the temporary result after applying the profile.

## LuCI v0.2.0

### Signed install and updates

The [signed feed](https://github.com/daniil5uvorov/concord-clash/tree/e7ab73e934acfd672b55cd139b625ad4bcf891dd) installed the universal IPK on an x86-64 OpenWrt 24.10.8 guest without an existing app, feed key or profile. The wizard selected Popular without UPX with 65 MiB available. Both setup screens passed English and Russian layout checks from 320 to 1280 pixels.

On two other guests, **Update app** on 24.10.8 (opkg) and **Update all** on ARM64 25.12.2 (apk) upgraded v0.1.9 to v0.2.0. Checksums of the profile, mode, core, bundle selection and dashboard secret matched before and after. The running ARM64 core kept its PID and returned HTTP 200 through Hysteria 2 after the upgrade. The stopped x86-64 service remained stopped.

### VPS and LAN tests

A disposable OpenWrt 25.12.2 ARM64 guest connected over SSH to two separate Linux guests using a forwarded IPv4 address. On Debian 12 ARM64, each Full listener returned HTTP 200 from `https://example.org/` through the local proxy. Logs recorded VLESS with REALITY and XHTTP, Hysteria 2, AnyTLS, Shadowsocks, TUIC, Mieru, Trojan, VMess and Snell individually. The generated sslip.io name resolved to the connection IP and matched the server certificate. The test used the local AnyTLS listener for the REALITY handshake.

On Ubuntu Server 24.04 ARM64 a browser completed the LuCI wizard with a temporary key, a verified SSH fingerprint and passwordless sudo. The service started and the VPS removed the temporary authorization. A repeat setup reused the service. Separate SSH tests exercised password and private-key login. Restoring the previous profile returned the original YAML byte for byte. An unreachable proxy triggered rollback and the previous service resumed.

With the final random port allocation, Debian 12 ran Popular and removed the redirect on stop. Ubuntu Server 24.04 ran Full. Each of the nine generated clients passed configuration validation without warnings and returned HTTP 200 on OpenWrt. The wizard also connected with Hysteria 2 selected. During 32 consecutive HTTPS requests through Hysteria 2, all 32 returned HTTP 200. A 73-second packet capture on the VPS showed five distinct UDP destination ports within the generated 32-port range. Reconnecting kept the same ports and a single redirect.

The seven tabs were exercised in English and Russian at 320, 390, 600, 768 and 1280 pixels on the ARM64 guest. On OpenWrt 24.10.8 x86-64, a separate network namespace tested LAN clients using TUN, mixed and TPROXY with Fake-IP. Checks covered dashboard authentication, invalid YAML, routing, DNS, traffic logs and cleanup.

These tests used local QEMU networking. Other allowed distribution versions, public VPS firewalls and physical routers were not tested.

## LuCI v0.1.9

The tests use disposable QEMU guests. The project does not claim coverage of every physical router, phone or subscription provider.

### Published feed

Both guests used the [signed public feed](https://github.com/daniil5uvorov/concord-clash/tree/645faacee4eb5a7d2cd7a4fbb8013491b0b98582). To test the new buttons against an older installed package, we preloaded the v0.1.9 updater and UI on the v0.1.8 guests. Stock v0.1.8 users need to [upgrade the app once through LuCI's package manager](feed.md#getting-the-update-buttons).

* **OpenWrt 25.12.2 ARM64 (apk).** A single click on **Update all** upgraded the app from 0.1.8-r1 to 0.1.9-r1 and the uncompressed Popular core from v0.1.1 to v0.1.3. The core restarted. Checksums of the profile, mode, build selection, dashboard secret and domain list stayed the same. HTTPS requests to `example.org` through the local proxy returned HTTP 200 before and after the upgrade. Both matched the `work` rule and used DIRECT. Repeating the update with both components current left the process running with the same PID.
* **OpenWrt 24.10.8 x86-64 (opkg).** **Update app** replaced the architecture-specific 0.1.8-r1 IPK with the universal 0.1.9-r1 IPK. The Popular UPX core kept its PID. Checksums of the binary, profile, build selection, mode and dashboard secret stayed the same.

### Staged tests

| Scenario | Result |
| --- | --- |
| OpenWrt 24.10.8 x86-64, opkg | A browser-driven staged upgrade from the v0.1.8 architecture-specific IPK to the v0.1.9 universal IPK preserved the running PID, binary, selection, mode and profile. |
| OpenWrt 25.12.2 ARM64, apk | The updater installed the signed universal APK in an isolated repository. The active service kept its PID and file checksums. |
| Core replacement | The x86-64 guest installed the v0.1.3 Popular UPX binary over an earlier build, kept its bundle and format, and returned to running state. The ARM64 guest skipped an identical binary. |
| Rejection paths | The guest rejected altered manifest data, a corrupt IPK and a corrupt APK. Shell tests exercise downgrades, wrong hashes, invalid bundle metadata, restoration of starter files and rollback after simulated startup failure. |
| Browser | Chrome tested the English and Russian wizard and seven tabs at 320, 390, 600, 768 and 1280 px. The [gallery](screenshots.md) uses test data. |

The staged tests used a disposable manifest signing key, released packages and a locally built candidate IPK. They exercised the package managers inside the VMs.

## Reproducing the checks

From the repository root, run the following commands with Node.js, Python 3 and a POSIX shell.

```sh
python3 -m unittest discover tests
node tests/ui.cjs
sh tests/arch.sh
sh tests/upgrade.sh
sh tests/install.sh
python3 packaging/package.py ipk
```

For browser checks, install Chrome and make `playwright-core` available to Node. Use a disposable LuCI guest bound to localhost. Run the [tab checks](../tests/tabs.cjs) with `LUCI_PORT=18089` and the [settings checks](../tests/settings-layout.cjs) as described below. Never use a customer profile for screenshots. Test updates with a temporary profile, record checksums and process IDs and verify the installed package with the native package manager. Test a failed download before a live upgrade.

## Historical results

The following sections record earlier releases. Binary sizes, supported profiles and test scope belong to the named release. See the [current catalog](../luci-app-concord-clash/rootfs/opt/concord-clash/catalog) for present sizes.

## LuCI v0.1.4

An OpenWrt 25.12.2 ARM64 VM ran the Popular core from the v0.1.3 catalog. The test used a local subscription fixture, an explicit HTTP proxy request and LuCI in Chromium. A domain list created through the form appeared in the YAML editor. A route edited in YAML appeared back in the form. The controller log showed the matching list and DIRECT or REJECT as selected.

A TXT import created 5,300 domains. The browser saved the 163,945-byte profile, read it back, then removed the list. The Concord PID stayed the same during the rule reload. An ordinary successful connection appeared at info and debug levels, was absent at warning level and the collector was off at silent level.

On the ARM64 VM, the branch URL initially returned a cached 0.1.3 index. The test upgraded from 0.1.2 to 0.1.3, then to 0.1.4 using the signed index at feed commit `2314e75`. SHA-256 checks confirmed that the subscription profile, core executable, mode, build selection and panel secret were unchanged. After the service restarted, the subscription group and both LAN interception rules were active.

On OpenWrt 24.10.8 x86-64, installing the universal IPK over 0.1.2 preserved the profile and UPX core. LuCI opened the settings, lists and logs. A local HTTP proxy request produced a DIRECT entry.

These tests used disposable virtual machines. They do not measure throughput or transparent forwarding on physical routers.

## LuCI v0.1.2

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

No physical routers or customer subscriptions were used. The tests do not cover every individual protocol, every CPU model or every package and firmware combination. Those early test binaries were built locally.

## LuCI v0.1.5

The ARM64 OpenWrt 25.12.2 test used a separate network namespace with a veth connected to the LAN bridge. In TUN, mixed and TPROXY modes the client resolved a synthetic address and completed an HTTPS request. Stopping the service removed the interception rules and preserved the original DHCP configuration. Whitelist and rule filters returned a real address for the exception domain. A UDP probe in mixed mode incremented the TUN counter and appeared in the core log.

The browser test wrote 5,300 domains to a TXT file, reloaded the page, verified the final entry and deleted the list. A hot edit of the provider file changed a real client request from DIRECT to REJECT and back without changing the PID. An invalid profile left the previous files in place. On OpenWrt 24.10.8 x86-64, a v0.1.4 inline list migrated to a file on save and the LuCI button installed kmod-tun through opkg.

`tests/lan.sh` is destructive to the test profile. Run it only on a disposable VM with the namespace and dependencies described in its header.

## LuCI v0.1.6

During the v0.1.5 upgrade test, an active v0.1.4 LAN service left its TPROXY route behind when stopped by the new scripts. The newer scripts expected a per-transport ownership marker. Version 0.1.6 also recognizes the legacy active marker. The regression test in `tests/upgrade.sh` exercises legacy cleanup, TUN-only cleanup and a repeated stop. Prefer v0.1.6 or later for live upgrades.

The signed feed upgrade from v0.1.4 to v0.1.6-r1 ran on OpenWrt 25.12.2 ARM64 with TPROXY active. The stored profile, core binary, mode, build identifier and controller secret retained their SHA-256 checksums. The service restarted with its previous subscription fixture and boot setting.

In LuCI, the test edited the old inline domain list, selected TUN, enabled Fake-IP and disabled traffic recording. After applying, the profile referenced `./lst/cc-domains.txt` and the running configuration used `log-level: silent`. The client received `198.18.0.4` for the test domain and completed an HTTPS request. The traffic collector pipe was absent and the log still contained the same nine lines after another request.

## LuCI v0.1.7

On an OpenWrt 24.10.8 x86-64 VM with the Bootstrap theme, the Chrome test measured a 13 px vertical offset between the recording checkbox and the log level selector before the fix and 0 px afterwards. It checked the four capture modes at viewport widths of 320, 390, 600, 768 and 1280 px, including the expanded Fake-IP and HWID controls. These are browser viewport tests, not physical phone tests.

To reproduce, use a disposable passwordless LuCI VM on localhost with an installed core and a test subscription. Install Chrome and make `playwright-core` available to Node. Run `LUCI_PORT=18089 node tests/settings-layout.cjs`. The test only changes the draft and never applies it.

## LuCI v0.1.8

The Chrome test covered the first-run wizard and all seven tabs in English and Russian on an OpenWrt 24.10.8 x86-64 VM. At widths of 320, 390, 600, 768 and 1280 px it checked for overflow, including the list editor and expanded help. It changed languages while editing a test subscription and while choosing the core bundle. On OpenWrt 25.12.2 ARM64 a separate 375 × 812 touch viewport test started a local DIRECT profile through the YAML editor and returned to Overview after visiting Subscription.

Run `node tests/tabs.cjs` with the same local setup as the v0.1.7 check, using a disposable test subscription. Use `STATE=core` before installing the core and `STATE=setup` with a core but no profile. The optional `SHOTS` prefix writes screenshots, including the YAML editor. Use dummy data only.
