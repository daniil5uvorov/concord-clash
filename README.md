# Concord Clash

Set up the [Concord](https://github.com/concord-net/concord/tree/fcd534e14290150415c52bff02509ad330499105) proxy core from LuCI on OpenWrt. Choose a bundle, connect a subscription or [set up your own VPS](docs/server.md), then manage routes and open the local MetaCubeXD dashboard from your phone or computer.

**[Quick install](#quick-install-over-ssh)** · [Setup wizard](#setup-wizard) · [Update from LuCI](#update-from-luci) · [All screenshots](docs/screenshots.md) · [Downloads](https://github.com/daniil5uvorov/concord-clash/releases/latest) · [Standalone cores](https://github.com/daniil5uvorov/concord-openwrt/releases/latest) · [Test results](docs/verification.md)

![Concord Clash running in LuCI with the MetaCubeXD shortcut, active core and update controls](docs/overview.png)

## Quick install over SSH

Connect to your OpenWrt 24.10 or 25.12 router as root. The [installer](https://github.com/daniil5uvorov/concord-clash/blob/install-v2/install.sh) checks the firmware architecture, adds a **system-wide signing key** for our third-party feed and installs the universal LuCI package. Run this only if you trust the publisher.

```sh
wget -qO- https://raw.githubusercontent.com/daniil5uvorov/concord-clash/install-v2/install.sh | sh
```

Open **Services → Concord Clash** in LuCI. Follow the [setup wizard](#setup-wizard) below or [install through the LuCI package manager](#install-with-the-luci-package-manager).

## Setup wizard

### 1. Choose a core

The wizard detects the router architecture and available storage. Choose the [bundle](#choose-a-core) that supports your subscription. The wizard downloads a prebuilt core. Packages with a bundled core skip this step.

![LuCI wizard showing Popular, Extended and Full with sizes for an x86-64 router](docs/wizard.png)

### 2. Connect a subscription or set up a server

For a VPS, select **Set up your VPS** and follow [the server guide](docs/server.md). For a subscription, paste your HTTPS Clash link. Choose **Wi-Fi and wired devices** to route IPv4 traffic from connected devices, or leave **Router only** selected for a local proxy. Click **Check and start**.

![LuCI wizard with the subscription field, device options and Check and start button](docs/subscription.png)

To try the dashboard without a subscription, leave **Router only** selected, open **YAML editor** and start the example DIRECT profile. Open **MetaCubeXD** from Overview. This test sends traffic directly and leaves other devices on their current connection.

### Use your own VPS

Choose **Set up your VPS** in the wizard or Overview. Use Ubuntu Server 22.04, 24.04 or 26.04 LTS or Debian 12 or 13 on x86-64 or ARM64. Enter the IPv4 address, verify SSH access and choose the first protocol. Select **Install server**, allow the displayed ports in the firewall and click **Connect**. Ports are random. Hysteria 2 hops across 32 UDP ports at random intervals of 10–20 seconds. The router checks HTTPS and restores the previous profile if the test fails. [Server requirements, ports and recovery](docs/server.md).

![Concord Clash server setup in LuCI](docs/server.png)

### Connect multiple servers

Open **Servers → Add VPS** for each host or **Servers → Add a subscription** for each HTTPS feed. Choose individual live nodes from the same or different subscriptions and combine them with your own servers. Your current rules, subscription and device settings stay in place. Choose a server and protocol at each end of a bridge, then click **Test and add bridge**. Concord handles the connection on the router. Each server also remains available directly.

For example, use **Germany** as the default exit and send selected domains through **Moscow → Germany** in **Lists**. Use **Swap servers** to create the reverse direction, or choose a saved bridge as the dialer to extend it to a third server. [Route examples and requirements](docs/server.md#servers-and-bridges).

![Three servers with direct access, two bridges and a longer route in LuCI](docs/servers.png)

Use local servers, subscriptions or inline YAML providers at either end of a bridge. It compares IPs with IPs and domain names with domain names, ignoring ports and protocols. No DNS lookups are needed. Subscription nodes are identified by their provider and exact name. Changes to ports, addresses and credentials follow the feed. A removed node blocks the affected route after a successful refresh. [How to use subscription bridges](docs/server.md#subscription-nodes).

[![Two subscription nodes with their distinct server addresses in LuCI](docs/subscription-bridges.png)](docs/subscription-bridges-mobile.png)

## Update from LuCI

From v0.1.9, open **Services → Concord Clash → Overview → Updates**. Select **Update all** to check and install available versions in one action. **Update app** and **Update core** work separately. **Check for updates** previews the versions without installing anything. Save your edits first. A running core briefly restarts when its binary changes. Starting with v0.4.4, the app refreshes its view within LuCI. **Reopen** retries a failed refresh without repeating the installation.

On v0.1.8 or earlier, install the new universal package once from **System → Software** or **System → Packages** using the [signed feed](docs/feed.md#first-run-and-updates). Reload LuCI after the upgrade. [See the update controls](docs/updates.png).

## Install with the LuCI package manager

**[Enable the signed Concord Clash feed](docs/feed.md)**, update the package lists under **System → Software**, search for `luci-app-concord-clash` and click **Install**. This optional third-party feed supports OpenWrt 24.10 and 25.12. OpenWrt 24.10 supports setup by URL in LuCI. On 25.12, adding the public key requires a one-time SSH session.

## Which file should I download for manual installation?

| OpenWrt | Package manager | Recommended package |
| --- | --- | --- |
| 24.10 | opkg | The file ending in `_all.ipk` |
| 25.12 | apk | The file ending in `.noarch.apk` |

The universal package contains LuCI and MetaCubeXD. The wizard detects the router's architecture and downloads the selected core from GitHub Releases. There is no build step on your phone, computer or router.

If your router cannot reach GitHub, download a package with the exact `DISTRIB_ARCH` suffix of your firmware. It includes the UPX-compressed Popular core. You can switch formats later from the core selection screen. Your router still needs access to its OpenWrt feeds for any missing dependencies.

## First setup

1. If you installed from the feed, skip to step 2. For manual installation, verify the file against `SHA256SUMS` from the release. In LuCI, open **System → Software** or **Packages**, update the package lists and upload the file. The packages are outside the official OpenWrt feed. The APK files on the release page are unsigned. On OpenWrt 25.12, use the signed feed above to install through LuCI.
2. Open **Services → Concord Clash**. Install **Popular**, **Extended** or **Full** according to the protocols in your subscription. The wizard detects the processor and chooses the compression format. Packages with a bundled core skip this step.
3. Paste your HTTPS Clash subscription link. Choose **Wi-Fi and wired devices** to capture IPv4 traffic from connected devices or **Router only** for a local HTTP/SOCKS5 proxy on `127.0.0.1:7890`. Router only is the default on a fresh install.
4. Click **Check and start**. Confirm LAN capture if prompted. Open **MetaCubeXD** from Overview and choose a server in the **Proxy** group.

For a custom profile, open **YAML editor** instead. Remove `external-controller`, `external-ui`, `secret`, `allow-lan`, `mixed-port` and `tproxy-port` from imported YAML. The wizard sets these fields. The sample DIRECT profile sends traffic directly. **Stop** also disables automatic startup.

The interface follows the LuCI page language and falls back to English for unsupported locales. Switch between English and Russian in the header. Each browser remembers its own choice. Expand **What do these options do?** in Settings for guidance.

## Managing an existing profile

After setup, open **Services → Concord Clash**. See the [list editor](docs/routing-lists.png), [settings](docs/settings.png) and [full screenshot gallery](docs/screenshots.md).

- **Lists** creates local domain and IPv4/CIDR lists. Paste one entry per line or import a TXT file. `example.org` includes subdomains. Use `=example.org` for one exact host. Choose a proxy group, an individual outbound, DIRECT or REJECT. Use the MATCH selector for all other traffic. Put exceptions above broader lists.
- **YAML** shows the same draft. Each local list gets a text file in `/opt/concord-clash/lst/`, a file provider in `rule-providers` and a matching `RULE-SET` in `rules`. The app copies the files into the runtime directory before loading Concord. Changing a route there updates the form. Disabling a list keeps its file and removes the active rule. To migrate v0.1.4 inline `cc-*` domain and IPv4 lists, open **Lists**, review them and click **Save and apply**. Existing keys and actions are retained. For backups, include both `profile.yaml` and `lst/`. Imported providers retain their sources. Edit complex rules and multi-route providers in YAML.
- **Subscription** updates a wizard subscription without losing the lists. Replacing a custom YAML profile with a subscription creates a fresh profile.
- **Settings** selects the capture mode, interfaces, Fake-IP settings, routing mode, startup, domain sniffing, QUIC blocking, TCP concurrency, unified delay, subscription interval, storage and logging level. Use rule mode to apply lists.
- **Log** follows Concord traffic in RAM. Choose `info` to see destinations, matching rules and outbound nodes. The display refreshes every two seconds. Uncheck **Record traffic** in settings to select `silent` and stop recording. Pausing the display alone does not stop recording. Avoid sharing logs or profiles publicly.

Use **Save and apply** to validate the draft and apply it. List-only changes reload the running core through its controller. The YAML tab also offers a live reload for compatible edits. Changes to network settings, subscription providers or the log level require a service restart and can briefly interrupt traffic. On the first upgrade from 0.1.2 or 0.1.3, start the service or apply settings once to start the new log collector. Refresh the browser cache if the old wizard is still visible.

The browser editor uses [yaml 2.9.1](https://github.com/eemeli/yaml) under ISC. Its license ships beside the local browser bundle. To rebuild it, use esbuild 0.27.4 with `node_modules/yaml/browser/index.js --bundle --platform=browser --global-name=CCYaml --minify`.

## Choose a core

| Profile | Outbound protocols |
| --- | --- |
| **Popular** | VLESS with REALITY and XHTTP, Hysteria 2, AnyTLS, Naive and WireGuard with AmneziaWG |
| **Extended** | Popular plus Shadowsocks, TUIC, OpenVPN, Mieru and MASQUE |
| **Full** | Extended plus VMess, Trojan, HTTP, SOCKS5, SSH, SSR, Hysteria, Gost Relay, Snell and ShadowQUIC |

Every profile supports VLESS with REALITY and XHTTP together. Set `network: xhttp` and use `reality-opts` and `xhttp-opts`. The tested mode is `stream-one`. This revision does not support REALITY over XHTTP with HTTP/3. AmneziaWG uses `amnezia-wg-option` on a `wireguard` node. Full includes all 20 supported outbound protocols. EasyTier and Tailscale require separate libraries and are excluded.

### Automatic compression

On ARM64 and x86-64, the wizard selects the uncompressed binary when there is enough free space for the selected profile plus a 1 MiB reserve. Otherwise it selects UPX. If neither format fits, the wizard shows the shortfall and disables installation.

Open **Storage and UPX** and toggle **Use UPX compression** to override the choice. The sizes update immediately. Your choice stays in effect as you switch profiles until you click **Use automatic selection** or reload the page. An explicit choice is never silently replaced. ARMv7 and i686 only have UPX builds.

Use **Change core** to change the format of an existing installation. Updating the LuCI package alone does not decompress the installed core.

## Compatibility and storage

| CPU | OpenWrt package architectures |
| --- | --- |
| ARM64 / ARMv8 | aarch64_generic, aarch64_cortex-a53, aarch64_cortex-a72, aarch64_cortex-a76 |
| x86-64 | x86_64 |
| ARMv7 with VFPv3 or later | Cortex-A5, A7, A8, A9 and A15 variants listed in [the package matrix](packaging/package.py) |
| 32-bit x86 with SSE2 | i386_pentium4 |

The installer checks the firmware architecture and BusyBox ELF header, then verifies the downloaded executable. The stable installer excludes MIPS, ARMv5, ARMv6 and Pentium MMX. A standalone [mipsel_24kc preview](https://github.com/daniil5uvorov/concord-openwrt/releases/tag/mipsel-preview-1) is available for testing. A 64-bit CPU can run 32-bit firmware, so the firmware ABI determines the file.

**32 MiB flash and 128 MiB RAM.** Start with Popular and automatic UPX. Our [32 MiB QEMU test](docs/verification.md#32-mib-flash-lab) left about 1.9 MiB free with Popular and about 1 MiB with Full. Your firmware, extra packages and writable partition determine what fits. Keep internet access available during upgrades. Low-memory rollback may download the previous core again.

The LuCI package pins the URLs, sizes and SHA-256 digests of the core release. If two cores cannot fit side by side, the updater can [stage the replacement and rollback copy in RAM](docs/feed.md#small-routers). The installed file still needs to fit with 1 MiB left over. Keep the router powered on until completion. UPX reduces flash usage, but the process needs RAM to unpack. The dashboard uses about 8 MiB of RAM when extracted. On 128 MiB routers, open it from Overview after each service restart to unpack it on demand. The [core repository](https://github.com/daniil5uvorov/concord-openwrt) also publishes uncompressed binaries for ARM64 and x86-64.

## Network behavior

Package installation does not redirect traffic. Local mode serves HTTP and SOCKS5 on `127.0.0.1:7890`. Avoid running multiple proxies on the same ports.

LAN uses OpenWrt fw4 and nftables. Choose TPROXY, TUN or mixed TCP via TPROXY and UDP via TUN. Select incoming interfaces explicitly (automatic LAN by default) or exclude interfaces such as the WAN. In exclusion mode all other interfaces are eligible. Check all uplinks carefully. IPv6, private destinations and DHCP are outside capture. TPROXY uses priority 10521 and table 52201. TUN uses `cc-tun`, priority 10522 and table 52202. Use the module button in Settings if the firmware lacks `kmod-tun`. The kernel repository must match the running firmware. Concord has a single userspace TUN stack. There is no iptables backend or kill switch.

**Fake-IP** is optional. When enabled it intercepts TCP and UDP port 53 on the selected interfaces. Concord listens on LAN port 7874 and uses the router resolver by default. It leaves dnsmasq configuration intact. Use blacklist for real-IP exceptions, whitelist for synthetic answers only on listed hosts, or rule mode for ordered DNS rules. Private DNS and encrypted DNS can bypass capture. Optional range-only capture bypasses other real IPs unless explicitly added to the extra CIDRs or collected from local non-DIRECT IPv4 lists. Remote binary rule sets are not decoded by the firewall. The router's own traffic to fake addresses is marked too. Exclusion mode without Fake-IP can also capture eligible non-root router traffic.

Provider caches are in RAM by default. Optional disk storage uses bind mounts for the standard provider and ruleset directories. HWID headers are off by default. Enabling them sends the device identifier, model and OS data to HTTP proxy providers. Only enable this for trusted providers. See [the feature guide](docs/features.md) for routing and storage limits.

[MetaCubeXD](https://github.com/MetaCubeX/metacubexd/tree/6691dd6aedb5b1afb7b881308538a5be623c70d2) ships in every package. Concord serves the dashboard from a real `ui` directory under `/tmp/concord-clash`. Persistent settings live in `/opt/concord-clash`. Rebooting clears runtime changes, cached subscriptions and downloaded geodata from RAM. Save permanent changes in LuCI.

The dashboard uses HTTP on the router's LAN IPv4 address at port 9090 under `/ui/`. The static files are visible to the LAN. The controller API requires a random secret passed in the link fragment. Use a trusted network, keep the port off the WAN and avoid sharing the dashboard URL.

## Build and publish

The [core repository](https://github.com/daniil5uvorov/concord-openwrt) checks for stable Concord releases every three hours. This project checks for new complete core catalogs hourly, publishes app packages and updates the signed feed. See [publishing](docs/publishing.md) for recovery steps. Updates are offered in the app and in the package manager. The router installs them only when requested.

To update the pinned core manually, copy `catalog.txt` from a verified [core release](https://github.com/daniil5uvorov/concord-openwrt/releases) into `luci-app-concord-clash/rootfs/opt/concord-clash/catalog` and commit it. Pushing a new `vX.Y.Z` tag builds IPK and APK packages and publishes them after verification. A manual workflow run creates artifacts without publishing.

```sh
python3 -m unittest discover tests
node tests/ui.cjs
sh tests/arch.sh
python3 packaging/release.py ipk
```

APK packaging requires a disposable Linux environment with apk-tools 3 and mkpkg. See [the workflow](.github/workflows/build.yml). Run `tests/openwrt.sh` only on a disposable VM because it replaces the test profile and starts the service.

## Licensing

Concord Clash uses [GPL-2.0-only](LICENSE). Keep copyright notices, identify changes and provide corresponding source when redistributing under the license. See [component notices](luci-app-concord-clash/rootfs/opt/concord-clash/NOTICE). The separate Concord executable uses GPL-3.0-or-later. MetaCubeXD uses MIT and the YAML parser uses ISC. [Ace](https://github.com/ajaxorg/ace-builds/tree/v1.5.0) uses [BSD-3-Clause](luci-app-concord-clash/rootfs/www/luci-static/resources/view/concord-clash/ace/LICENSE). Release assets include the app and core source archives, build script and third-party notices.
