# Concord Clash

Set up the [Concord](https://github.com/concord-net/concord/tree/fcd534e14290150415c52bff02509ad330499105) proxy core from LuCI on OpenWrt. This fork of [SSClash 4.7.1](https://github.com/zerolabnet/SSClash/tree/4ee3075) includes a first-run wizard and a local MetaCubeXD dashboard. Configure it in a browser on your phone or computer.

**[Download Concord Clash](https://github.com/daniil5uvorov/concord-clash/releases/latest)** · [Standalone cores](https://github.com/daniil5uvorov/concord-openwrt/releases/latest) · [Test results](docs/verification.md)

## Quick install over SSH

Connect to your OpenWrt 24.10 or 25.12 router as root. The [installer](https://github.com/daniil5uvorov/concord-clash/blob/install-v2/install.sh) checks the firmware architecture, adds a **system-wide signing key** for our third-party feed and installs the universal LuCI package. Run this only if you trust the publisher.

```sh
wget -qO- https://raw.githubusercontent.com/daniil5uvorov/concord-clash/install-v2/install.sh | sh
```

Open **Services → Concord Clash** in LuCI. Choose Popular and open the YAML editor. To test without redirecting LAN traffic, keep the example DIRECT profile, use local mode, start the service and open MetaCubeXD. This verifies the dashboard without connecting to a proxy server. See [first setup](#first-setup) to add your subscription.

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
2. Open **Services → Concord Clash**. Select **Popular**, **Extended** or **Full** and press the install button. The wizard displays the download size and checks the available space. If your package includes a core, you can go straight to the configuration step.
3. Enter an HTTPS URL for a Clash subscription or paste a trusted YAML configuration. Remove `external-controller`, `external-ui`, `secret`, `allow-lan`, `mixed-port` and `tproxy-port` from imported YAML. The wizard sets these fields. The sample DIRECT profile sends traffic directly.
4. Choose local mode first, then validate and start the service. Open **MetaCubeXD** from LuCI to check your nodes and proxy groups.
5. To route traffic from LAN devices, open Settings and select LAN mode. Check automatic startup there. The Stop button also disables automatic startup.

The current wizard uses Russian labels. The three profile names are the same in all packages.

## Managing an existing profile

After setup, open **Services → Concord Clash**. Navigation labels below follow the Russian UI. See the [list editor](docs/routing-lists.png) and [service settings](docs/settings.png).

- **Списки** creates local domain and IPv4/CIDR lists. Paste one entry per line or import a TXT file. `example.org` includes subdomains. Use `=example.org` for one exact host. Choose a proxy group, an individual outbound, DIRECT or REJECT. Use the MATCH selector for all other traffic. Put exceptions above broader lists.
- **YAML** shows the same draft. A new list adds an inline `cc-*` entry to `rule-providers` and a matching `RULE-SET` in `rules`. Changing a route there updates the form. Disabling a list keeps its payload and removes the active rule. Imported providers retain their sources. Edit complex rules and multi-route providers in YAML.
- **Подписка** updates a wizard subscription without losing the lists. Replacing a custom YAML profile with a subscription creates a fresh profile.
- **Настройки** selects local or LAN mode, the incoming interface, routing mode, automatic startup, domain sniffing, QUIC blocking, TCP concurrency, unified delay, subscription interval and logging level. Use rule mode to apply lists.
- **Журнал** follows Concord traffic in RAM. Choose `info` to see destinations, matching rules and outbound nodes. The display refreshes every two seconds. Avoid sharing logs or profiles publicly.

Use **Сохранить и применить** to validate the draft and apply it. List-only changes reload the running core through its controller. Other settings can briefly interrupt proxy traffic. On the first upgrade from 0.1.2 or 0.1.3, start the service or apply settings once to start the new log collector. Refresh the browser cache if the old wizard is still visible.

The browser editor uses [yaml 2.9.1](https://github.com/eemeli/yaml) under MIT. Its license ships beside the local browser bundle. To rebuild it, use esbuild 0.27.4 with `node_modules/yaml/browser/index.js --bundle --platform=browser --global-name=CCYaml --minify`.

## Choose a core

| Profile | Outbound protocols |
| --- | --- |
| **Popular** | VLESS with REALITY and XHTTP, Hysteria 2, AnyTLS, Naive and WireGuard with AmneziaWG |
| **Extended** | Popular plus Shadowsocks, TUIC, OpenVPN, Mieru and MASQUE |
| **Full** | Extended plus VMess, Trojan, HTTP, SOCKS5, SSH, SSR, Hysteria, Gost Relay, Snell and ShadowQUIC |

Every profile supports VLESS with REALITY and XHTTP together. Set `network: xhttp` and use `reality-opts` and `xhttp-opts`. The tested mode is `stream-one`. This revision does not support REALITY over XHTTP with HTTP/3. AmneziaWG uses `amnezia-wg-option` on a `wireguard` node. Full includes all 20 supported outbound protocols. EasyTier and Tailscale require separate libraries and are excluded.

### Automatic compression

On ARM64 and x86-64, the wizard selects the uncompressed binary when there is enough free space for the selected profile plus a 1 MiB reserve. Otherwise it selects UPX. If neither format fits, the wizard shows the shortfall and disables installation.

Toggle **UPX** to override the choice. The sizes update immediately. Your choice stays in effect as you switch profiles until you click **Автовыбор** (automatic selection) or leave the screen. An explicit choice is never silently replaced. ARMv7 and i686 only have UPX builds.

Use **Сменить ядро** (change core) to change the format of an existing installation. Updating the LuCI package alone does not decompress the installed core.

![Choosing a profile in LuCI](docs/wizard-mobile.png)

## Compatibility and storage

| CPU | OpenWrt package architectures |
| --- | --- |
| ARM64 / ARMv8 | aarch64_generic, aarch64_cortex-a53, aarch64_cortex-a72, aarch64_cortex-a76 |
| x86-64 | x86_64 |
| ARMv7 with VFPv3 or later | Cortex-A5, A7, A8, A9 and A15 variants listed in [the package matrix](packaging/package.py) |
| 32-bit x86 with SSE2 | i386_pentium4 |

The installer checks the firmware architecture and BusyBox ELF header, then verifies the downloaded executable. MIPS, ARMv5, ARMv6 and Pentium MMX are unsupported. A 64-bit CPU can run 32-bit firmware, so the firmware ABI determines the file.

The LuCI package pins the URLs, sizes and SHA-256 digests of the core release. A replacement needs room for the entire new file plus 1 MiB. The previous binary is retained while an active service restarts. UPX reduces flash usage, but the process needs RAM to unpack. The dashboard uses about 8 MiB of RAM when extracted. The [core repository](https://github.com/daniil5uvorov/concord-openwrt) also publishes uncompressed binaries for ARM64 and x86-64.

## Network behavior

Package installation does not redirect traffic. Local mode serves HTTP and SOCKS5 on `127.0.0.1:7890`. Avoid running multiple proxies on the same ports.

LAN mode uses nftables TPROXY for public IPv4 TCP and UDP traffic from the selected interface (by default `lan`), except ports 53, 67 and 68. DNS, IPv6, private addresses and the router's own traffic retain their usual routes. This mode requires fw4, ip-full, kmod-nft-tproxy, rule priority 10521 and routing table 52201. Stopping the service removes its rules. There is no kill switch. The built-in list editor stores rules in the profile. TUN and iptables are outside this release.

[MetaCubeXD](https://github.com/MetaCubeX/metacubexd/tree/6691dd6aedb5b1afb7b881308538a5be623c70d2) ships in every package. Concord serves the dashboard from a real `ui` directory under `/tmp/concord-clash`. Persistent settings live in `/opt/concord-clash`. Rebooting clears runtime changes, cached subscriptions and downloaded geodata from RAM. Save permanent changes in LuCI.

The dashboard uses HTTP on the router's LAN IPv4 address at port 9090 under `/ui/`. The static files are visible to the LAN. The controller API requires a random secret passed in the link fragment. Use a trusted network, keep the port off the WAN and avoid sharing the dashboard URL.

## Build and publish

The [core repository](https://github.com/daniil5uvorov/concord-openwrt) checks for stable Concord releases every three hours. This project checks for new complete core catalogs hourly, publishes app packages and updates the signed feed. See [publishing](docs/publishing.md) for recovery steps. Updates are offered in the package manager. Nothing is pushed to running routers.

To update the pinned core manually, copy `catalog.txt` from a verified [core release](https://github.com/daniil5uvorov/concord-openwrt/releases) into `luci-app-concord-clash/rootfs/opt/concord-clash/catalog` and commit it. Pushing a new `vX.Y.Z` tag builds IPK and APK packages and publishes them after verification. A manual workflow run creates artifacts without publishing.

```sh
python3 -m unittest discover tests
node tests/ui.cjs
sh tests/arch.sh
python3 packaging/release.py ipk
```

APK packaging requires a disposable Linux environment with apk-tools 3 and mkpkg. See [the workflow](.github/workflows/build.yml). Run `tests/openwrt.sh` only on a disposable VM because it replaces the test profile and starts the service.

SSClash is licensed under GPLv2, MetaCubeXD under MIT and Concord under GPLv3 or later. Release assets include the corresponding core source archive, build script and third-party notices.
