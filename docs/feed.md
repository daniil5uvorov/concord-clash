# Install from the Concord Clash package feed

This is a third-party feed. It adds a trusted signing key to the router. That key is trusted system-wide, including for packages outside Concord Clash. Only enable the feed if you trust the publisher. The feed currently serves one universal package, `luci-app-concord-clash`. It includes MetaCubeXD and downloads the selected core during setup.

For a single command that sets up the feed and installs the app, see [Quick install](../README.md#quick-install-over-ssh).

## OpenWrt 24.10 (opkg)

1. Open **System → Software** in LuCI.
2. Paste the following URL in **Download and install package** and confirm installation. The small `concord-clash-feed` package contains only the repository address and public key.

   ```text
   https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed/concord-clash-feed.ipk
   ```

3. Click **Update lists**, search for `luci-app-concord-clash` under **Available**, then click **Install**.

You can also [download the feed IPK](https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed/concord-clash-feed.ipk), verify it and choose **Upload Package**. The first IPK establishes trust. Its SHA-256 is `2dff8f956a0aca05b704e90fbe4be112ff977079ff6fc84e018223410ac42d1e`. The opkg key ID is `b3d5cbd109383d7e`.

## OpenWrt 25.12 (apk)

Stock LuCI cannot install a package signed by an unknown key. Connect to the router over SSH as root once and paste the block below. It checks the public key's SHA-256 before adding it. It leaves the official feeds and signature verification enabled.

```sh
(
  set -e
  base=https://raw.githubusercontent.com/daniil5uvorov/concord-clash/feed
  key=$(mktemp)
  trap 'rm -f "$key"' EXIT
  wget -O "$key" "$base/apk.pem"
  echo "70a80c12fcb2222682c99003f467ee82713408d53f4854a6724bf490fedc7117  $key" | sha256sum -c -
  cp "$key" /etc/apk/keys/concord-clash.pem
  echo "$base/apk/packages.adb" > /etc/apk/repositories.d/concord-clash.list
  apk update
)
```

In LuCI, open **System → Software**, search for `luci-app-concord-clash` under **Available** and click **Install**.

## First run and updates

Open **Services → Concord Clash**. The [two-step wizard](screenshots.md#first-run) detects the router ABI. Choose a protocol bundle and add a subscription, [set up a VPS](server.md) or import a trusted YAML profile. See [supported firmware and architectures](../README.md#compatibility-and-storage). The language selector in the header switches between English and Russian.

### Getting the update buttons

If the installed app predates v0.1.9, open **System → Software** or **System → Packages**, click **Update lists**, find `luci-app-concord-clash` in **Updates** and upgrade just that package. Reload LuCI without cached assets. The previous app has no self-update button. A router already using the signed feed needs no additional key or SSH session. For older manual installations with a bundled core, keep a backup of `/opt/concord-clash/` before using the package manager to switch to a universal package.

### Updating from the app

Open **Services → Concord Clash → Overview → Updates**. During setup, expand **App and core updates** below the wizard. Save or discard pending changes before installing. There is no scheduled installation on the router. See the [published feed tests](verification.md#published-feed) for the results on ARM64 and x86-64.

| Action | Result |
| --- | --- |
| Check for updates | Verifies the signed metadata and previews available versions. No package is installed. |
| Update app | Updates the universal LuCI package and its bundled dashboard. Preserves the installed core and settings. |
| Update core | Downloads the matching architecture, bundle and compression format if the binary differs. A running service briefly restarts. A stopped service stays stopped. |
| Update all | Checks both components, updates the application first, then replaces the core if needed. No separate check is required. |

Starting with v0.4.4, a successful update keeps the LuCI session and navigation in place. The application opens the new view after it can read the router state again. If loading fails repeatedly, select **Reopen** to retry the view without running the installer again. When upgrading from an older version, the previous page still controls that first reload. If it stays blank, reload LuCI once and check the installed version.

The core version is the release tag from [concord-openwrt](https://github.com/daniil5uvorov/concord-openwrt/releases). **Version unknown** means the installed bytes could not be matched to the local catalog or a recorded digest. Updating a managed bundle replaces a different binary with the signed catalog selection. Use **Core** to change the bundle or UPX preference. Before initial installation, install the core through the wizard.

The updater uses public keys shipped with the application and verifies a signed release manifest. It verifies the IPK digest on opkg and the APK and index signatures on apk. The updater does not add system keys or edit repository settings. It contacts the publisher only on request. The system-wide feed described above also makes updates available in the OpenWrt package manager.

[Desktop controls](updates.png) · [Phone controls](updates-mobile.png) · [Verification](verification.md)

### Small routers

Use the universal package and choose **Popular** with automatic compression first. Check actual free space after installing the dependencies. Flash size alone cannot predict what fits. UPX saves storage and needs memory at startup.

- The installer prefers a normal side-by-side replacement. Where flash is tight, it can reuse the space occupied by the old executable. It checks free RAM, temporary storage and a 1 MiB reserve on the destination. From v0.4.1, if Concord is running, the wizard first checks temporary storage and measures available RAM after pausing the core. It verifies the download and validates the profile before replacing the core. It keeps a verified rollback copy in RAM while writing the replacement. Identical verified installs avoid rewriting flash.
- On devices with less than 144 MiB of usable RAM, a staged UPX replacement releases that copy after the new executable has been verified on disk, before restarting Concord. If startup fails, the updater retrieves the exact previous GitHub release and checks its SHA-256 against the old executable before restoring it. Keep direct access to GitHub available. If recovery cannot download a matching file, reinstall the previous bundle from **Core**.
- Keep the router powered on. A RAM backup cannot survive power loss. If interrupted during replacement, check **Core** and reinstall the selected bundle if needed. If the running service has to stop for memory, connectivity through Concord will pause during the update. The router must be able to reach GitHub without the proxy.
- With less than 4 MiB free, the opkg updater can temporarily move the packaged dashboard archive to RAM to satisfy the package manager's full-size check. The package manager still enforces its own space checks. This feature requires an installed v0.4.0 or later updater. For a first upgrade from an older app, free space if opkg refuses the update.
- On devices reporting under 144 MiB of total RAM, the dashboard ships compressed and unpacks when opened from **Overview**. Open it again from LuCI after restarting the service. An app update can pause Concord to free RAM. For large feeds, many bridges or heavy traffic, allow more memory.

See the [32 MiB flash lab](verification.md#32-mib-flash-lab) and [48 MiB disk and 128 MiB RAM VM](verification.md#small-router-lab) for measured results.

### If an update fails

- **Connection or signature failure** — check the router clock, DNS and access to GitHub. A cached index can briefly lag a release. Retry later and keep signature checks enabled.
- **Not enough space** — check free flash and RAM. Switch to UPX on the Core tab if supported. The wizard blocks the operation if it cannot keep a rollback copy or leave 1 MiB free.
- **Startup failure** — the installer checks the candidate profile before switching binaries. If the replacement fails its startup check, it attempts to restore and restart the prior binary. Review **Log** and verify service status.
- **Partial update** — if the application upgraded but the core failed, the application stays upgraded. Reload LuCI and retry **Update core** after correcting the error. A package-manager failure may require repair from **System → Software**.
- **Backup warning** — a leftover `bin/concord.keep` may be the only copy of a starter core after a power loss. Preserve it and `build.keep` before recovery. Do not delete the backup blindly.

## Remove the feed

Removing the feed stops package-manager checks against this source. The in-app updater can still use its own pinned public keys on request. It leaves the installed app and its configuration in place.

- **24.10** — remove `concord-clash-feed` in LuCI and update the package lists. If you used the quick installer instead, run `rm -f /etc/opkg/concord-clash.conf /etc/opkg/keys/b3d5cbd109383d7e` and then `opkg update`.
- **25.12** — remove only the two files added above and refresh the index.

```sh
rm -f /etc/apk/repositories.d/concord-clash.list /etc/apk/keys/concord-clash.pem
apk update
```

## Verification

The public feed was tested with OpenWrt 24.10.8 x86-64 and 25.12.7 ARM64 in QEMU. The LuCI package manager backend listed and installed the app by name on both machines. The opkg test also installed the feed IPK directly by URL. The apk test used the key setup above. No physical router was used.
